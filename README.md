# Pit Boss Grill Control (Android)

An Android app to control a Pit Boss pellet smoker over Wi-Fi from the grill's
own Wi-Fi module (Pit Boss local RPC, `http://<ip>/rpc`). It gives a modern
control panel, a timed cook schedule, and audible alarms. It can also install
the local control web page on the grill from the phone.

No cloud account is used. The app talks only to the grill on your local network.

## Features

- **IP address setup** - enter the grill IP, save and test the connection.
- **Live control panel**
  - Current grill temperature on a gauge, with the target temperature marker.
  - ON / OFF state, fan, auger, igniter and feed (prime) indicators.
  - 4 meat probe tiles.
  - Target temperature ladder (model steps solid, other 5 °F steps dashed)
    and a 0-999 °F entry box.
  - **LIGHT GRILL** (power on), **GRILL OFF**, **FEED PELLETS** (prime on),
    **STOP FEED** (prime off).
- **Cook schedule**
  - Set a starting temperature, plus up to 4 new temperatures.
  - Each step changes the set temperature after N minutes from the schedule
    start (minutes must increase from step to step).
  - The app applies the steps while it is open and the grill is on.
  - Stopping the schedule, or turning the grill off, ends it. The set
    temperature stays where it is.
- **Sounds and alarms** (native sound and vibration, works even if WebView
  audio is blocked):
  - *Target reached* - one sound when the grill first reaches the set
    temperature (-10 °F / +40 °F).
  - *Runaway temperature* - grill is 75 °F or more over the set temperature
    for 3 readings in a row, or over 650 °F.
  - *Flameout* - grill is on, it is calling for heat (set temperature at least
    20 °F above the grill, fan on), and the grill temperature fell 35 °F or
    more over 5 minutes. That can mean the fire went out or the pellets ran out.
  - *System errors* - any controller flag: err1, err2, err3, high temp error,
    fan error, igniter error, auger motor error, out of pellets, ErL.
  - Active alarms show a bar at the top with **Silence**. Alarms repeat the
    sound every 45 seconds until silenced. **Event history** lists past alarms.
  - Each alarm sound can be turned on or off in the ALARMS tab, and tested.
- **Update web interface on grill** (SETUP tab)
  - Installs the bundled local control page on the grill at the given IP,
    with the same steps as `install.py`:
    1. `GET /` must answer.
    2. `PB.GetState` must work (stop on 401 / grill password).
    3. `Sys.GetInfo`: stop if `fs_free` < 20,480 bytes.
    4. Rename `index.html` to `index.YYYYmmdd-HHmm` (backup).
       `index.orig` is never touched.
    5. Inject the model values into the `const CFG=` line, upload in 768-byte
       pieces, read back and compare SHA-256 (restore backup on mismatch).
    6. `Sys.Reboot`, wait for the module, read back again and compare the
       page served by `GET /` with SHA-256.
  - The log is shown on screen.

## Safety

- **LIGHT GRILL** sends `FE0101FF`. It refuses when the grill is already on or
  when a fault flag is set (`noPellets`, `highTempErr`, `erL`, `fanErr`,
  `motorErr`, `hotErr`), and asks for confirmation ("Keep the lid open and the
  burn pot clear until the fire is lit").
- A set temperature alone does not light the grill.
- The schedule, alarms and polling run only while the app is open in the
  foreground. The app has no background service or notification. The screen
  stays on while the app is open.

## Install the app

- Build with Android Studio (open this folder), or with Gradle 8.7+:
  ```
  gradle assembleDebug
  ```
  (Optional: run `gradle wrapper --gradle-version 8.7` once to get `./gradlew`.)
  The APK is `app/build/outputs/apk/debug/app-debug.apk`.
- Requirements: JDK 17+, Android SDK platform 34, build-tools 34.0.0.
- The APK is debug-signed. Install it on the phone with `adb install` or by
  opening the file on the phone.
- Android 8.0 (API 26) or later. Uses the INTERNET and VIBRATE permissions and
  allows cleartext HTTP for the grill's local web server.

## First use

1. Phone and grill module on the same Wi-Fi network.
2. Open SETUP, type the grill IP (for example `192.168.1.148`), press
   **SAVE & CONNECT**.
3. Check the board and model match your grill (default `PBL` / `PB1150PS2`,
   180-500 °F, 4 probes). This sets the ladder and the web page config.
4. Optional: press **UPDATE WEB INTERFACE** to install the bundled page on the
   grill.
5. Go to GRILL, press **LIGHT GRILL**, confirm, then set a temperature.

## Project layout

```
settings.gradle, build.gradle, gradle.properties
app/build.gradle                      Android config (Java 17, minSdk 26, target 34)
app/src/main/AndroidManifest.xml
app/src/main/java/com/n4zxi/pitboss/MainActivity.java
      WebView shell, JavaScript bridge:
        Native.rpc(ip, method, params)       JSON-RPC to the grill
        Native.asset(name)                   read an app asset (models.json)
        Native.updateWeb(ip, board, model)   web page installer (Java port of install.py)
        Native.beep(kind) / Native.stopSound()  alarm tone + vibration
        Native.info()
app/src/main/assets/www/index.html    control panel layout and styles
app/src/main/assets/www/core.js       board tables, RPC bridge, mock device, polling, drawing
app/src/main/assets/www/ui.js         alarms, cook schedule, actions, setup, web updater
app/src/main/assets/grillpage.html    the local control page installed on the grill
app/src/main/assets/models.json       board lengths, 143 models and shared ladder strings
                                      (from pytboss grills.json), read by the UI through
                                      Native.asset and by the installer
```

The UI runs in a WebView. All network access is done in Java through the
`Native` bridge, so there are no cross-origin problems and no extra libraries.
The only build dependency is the Android Gradle Plugin 8.5.2.

## Grill protocol used

- RPC: `POST http://<ip>/rpc`, `Content-Type: text/plain;charset=UTF-8`,
  body `{"id":N,"method":"...","params":{...}}` (`params`, not `args`).
- `PB.GetState` returns `sc_12` (temperature frame `FE0C`) and `sc_11`
  (status frame `FE0B`). Offsets for 19 boards come from `pytboss`
  `grills.json` (`TB` object in the UI). 960 means "not connected" and shows
  as `-`.
- Commands (`PB.SendMCUCommand`): power on `FE0101FF`, power off `FE0102FF`,
  prime on `FE0801FF`, prime off `FE0800FF`, light on `FE0201FF`, light off
  `FE0202FF`, set temperature `FE0501` + 3 digit bytes + `FF`
  (225 -> `FE0501020205FF`).
- File system: `FS.ListExt`, `FS.Get`, `FS.Put`, `FS.Rename`, `FS.Remove`;
  reboot `Sys.Reboot`.
- PBL frame offsets (28-byte `sc_12` / 45-byte `sc_11`): temperature frame
  p1Target@2, p1@5, p2@8, p3@11, p4@14, smokerActTemp@17, grillSetTemp@20,
  grillTemp@23, isFahrenheit@26; status frame moduleIsOn@24 (=== 1), err1-3
  @25-27, highTempErr@28, fanErr@29, hotErr@30, motorErr@31, noPellets@32,
  erL@33, fanState@34, hotState@35, motorState@36, lightState@37,
  primeState@38.

## What was tested

- APK builds with Gradle 8.7 + AGP 8.5.2 (debug, 46 KB), package
  `com.n4zxi.pitboss`.
- UI checked in headless Chrome with the built-in mock device, using the files
  as committed in this repository: grill screen, schedule screen, setup
  screen, LIGHT GRILL -> confirm -> ON state, set temperature 250 °F.
- Alarm logic checked with simulated states: target reached, runaway
  (3 readings), flameout (300 -> 240 °F while set to 300 °F), out-of-pellets
  error flag.
- Schedule logic checked with the mock: sets the start temperature, applies
  step 1 at 60 min (280 °F), stops when the grill is turned off.
- Not tested: the app on a real Android phone, and `Native.updateWeb` against
  a real grill. The Python version of the same installer
  (`portable/install.py` from the earlier work) was run on the grill, and the
  Java code follows it step by step. Real sounds and vibration also need a
  check on the phone.
