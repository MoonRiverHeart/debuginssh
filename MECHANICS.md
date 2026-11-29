# FileTerm / DebugInSSH — mechanics recovered from the original binary

This document records the **real values, formulas and rules** that the rebuilt
web app now follows, and the address of the native function each one came from.
It is the reference for `app/src/mechanics.ts`: that file contains the same
numbers as constants, and the screens read them instead of using invented demo
values.

## What was analysed

| | |
|---|---|
| Target | `/bin/fileterm` |
| Format | ELF 64-bit PIE, x86-64, Rust + Tauri 2 + WebKitGTK |
| SHA-256 | `d719a114a8223cac53477ed2244356987bbcb947d0ccfc42f8b34a346bd32820` |
| Size | 71,831,664 bytes |
| Analysis mode | Deep mode (Ghidra enabled; the built-in clean-room lifter produced the listings below after Ghidra's analysis failed on this 50k-function binary) |
| Execution | None. The original program was **not run**; only static strings, references, disassembly and pseudo-C were read. |

The Rust symbols are intact, so the interesting functions can be selected by
name and then read directly. Addresses below are virtual addresses in the
unrelocated PIE image.

### Functions used as evidence

| Address | Symbol | What it establishes |
|---|---|---|
| `0x19ede90` | `fileterm_lib::commands::app_set_terminal_command_history` | history file path, entry cap `0x1f4` = 500 |
| `0x1e93120` | `…app_set_terminal_command_history::{closure#0}` inlined collector | trim + drop empty commands |
| `0x19ed940` | `fileterm_lib::commands::app_get_terminal_command_history` | reads a JSON array, drops malformed entries |
| `0x19cb650` | `<KeepalivePolicy>::from_profile` | keepalive keys, defaults and clamps |
| `0x1a04e00` | `fileterm_lib::services::transfers::prune_transfer_history` | 200-task trigger, detail cleanup, capacity shrink |
| `0x1a04ae0` | `fileterm_lib::services::transfers::retained_task_indexes` | which tasks survive pruning |
| `0x19e3d90` | `fileterm_lib::commands::normalize_ui_preferences` | zoom clamp, theme/tab-bar fallbacks, saved-theme limits |
| `0x19da500` | `fileterm_lib::commands::app_get_ui_preferences` | default preferences (`dark`, zoom 100, fallbacks) |
| `0x20b4320` | `<LogLevel>::parse` | the five accepted log levels, case-insensitive |
| `0x19edab0` | `fileterm_lib::commands::app_set_command_send_preferences` | 200-item cap for selected send tabs |
| `0x1a1ed70` | `SshConnectionDefaults::default` | monitoring defaults (not used by this build) |

Supporting data-path strings are interned in one `.rodata` blob at
`0x402e60`; their literal lengths were confirmed in the disassembly (for
example `mov edx, 0x14` before the history path).

---

## 1. Command history

### Persistence
- File: **`command-history.json`** (20 characters, passed with length `0x14`
  in `app_set_terminal_command_history` at `0x19ede90`).
- Shape: a JSON **array** of `TerminalCommandHistoryEntry`. The type metadata
  in the binary names the fields **`command`** and **`createdAt`**.
- `app_get_terminal_command_history` (`0x19ed940`) only accepts an array
  (serde tag `4`) and filters out values that do not deserialize.

### Rule: trim, reject blank, cap 500
In `app_set_terminal_command_history` the incoming vector length is converted
to bytes (`length * 0x20`) and the collector is called with `0x1f4`:

```
take(500, filter(|entry| !entry.command.trim().is_empty()))
```

The collector at `0x1e93120` calls `str::trim_matches(char::is_whitespace)` and
drops the entry when the trimmed length is zero. There is **no dedupe in the
backend** and **no time-based expiry** in this function.

### Rule: newest command wins in the UI
The original renderer (`apps/tauri/src/renderer/features/terminal/terminal-dock.tsx`,
`HISTORY_LIMIT = 40`) prepends the sent command, removes entries with the same
exact command text, and slices to 40 before persisting:

```ts
const deduped = prev.filter((entry) => entry.command !== trimmed)
const next = [{ command: trimmed, createdAt: now }, ...deduped].slice(0, HISTORY_LIMIT)
```

So the durable file can hold **500** entries; the terminal dock shows and
submits the newest **40**, one per exact command.

### Applied in this rebuild
- `COMMAND_HISTORY_LIMIT = 500`, `COMMAND_HISTORY_UI_LIMIT = 40`,
  `COMMAND_HISTORY_FILE = 'command-history.json'`.
- `normalizeCommandHistory()` trims every command, drops blanks, keeps one entry
  per exact command (newest wins), then caps at 500.
- `App.tsx` normalises state loaded from `localStorage` and passes every new
  entry through `appendCommandHistory()`.
- `Terminal.tsx` renders only the newest 40 and shows `mm / total` plus the
  “blank not saved · 500 max · newest wins” note.

---

## 2. SSH keepalive

`KeepalivePolicy::from_profile` at **`0x19cb650`** reads three profile keys.
The key names were read from the two string loads and the bytes at
`0x13fbe52`:

```
keepaliveEnabled
keepaliveIntervalSeconds
keepaliveMaxMisses
```

| Key | Default | Accepted / clamp |
|---|---|---|
| `keepaliveEnabled` | `true` (`mov bpl, 1`) | boolean |
| `keepaliveIntervalSeconds` | `30` (`0x1e`) | `max(value, 5)` then `min(…, 3600)` → **5–3600 s** |
| `keepaliveMaxMisses` | `3` | `min(value, 32)`; `0` falls back to `3` → **1–32** |

The disassembly is explicit:

```
0x19cb6c1  cmp rcx, 6          ; interval lower bound
0x19cb6c5  mov eax, 5
0x19cb6ca  cmovae rax, rcx
0x19cb6ce  cmp rax, 0xe10      ; 3600 upper bound
0x19cb6d4  mov r15d, 0xe10
0x19cb6da  cmovb r15, rax
…
0x19cb70f  cmp rcx, 0x20       ; max misses upper bound, 32
0x19cb71c  test al, 1
0x19cb71e  mov eax, 3          ; fallback
0x19cb723  cmovne rax, rdx
```

Returned policy layout (inferred from the stores):
`[0] = maxMisses`, `[8] = intervalSeconds`, `[0x10] = -1` when disabled and
`0` when enabled. The disabled sentinel is a real value, not a UI convention.

### Applied in this rebuild
- `KEEPALIVE_DEFAULT_ENABLED = true`
- `KEEPALIVE_INTERVAL_DEFAULT = 30`, min 5, max 3600
- `KEEPALIVE_MAX_MISSES_DEFAULT = 3`, fallback 3, min 1, max 32
- `resolveKeepalive()` reproduces the formula and the `-1 / 0` sentinel.
- Settings → Connection defaults now edits interval and max misses, clamps on
  blur, and shows the effective `interval / misses` policy.

---

## 3. Transfer journal

`prune_transfer_history` at **`0x1a04e00`** runs when `len >= 0xc9` (**201**).
It calls `retained_task_indexes` (`0x1a04ae0`), keeps the returned indices, and
then frees heavy per-task details.

`retained_task_indexes` implements this rule:

1. **Always keep** a task when its status is *not* `done`, `failed` or
   `cancelled`, **or** when `resumable` / `cleanupPending` is set.
2. Collect the finished tasks as `(index, timestamp)` pairs, where the
   timestamp is `updatedAt` falling back to `createdAt`.
3. Sort newest-first and take enough of them to fill
   `200 − (number of always-kept tasks)`.
4. Return the surviving indices. The caller then clears manifest entries,
   chunk lists and other finished-task payloads, and shrinks the vector when
   `capacity > 2 × len`.

The source counterpart confirms the same algorithm
(`apps/tauri/src/renderer/features/transfers/transfer-history.ts`):

```ts
if (!['done', 'failed', 'canceled'].includes(task.status) || task.resumable || task.cleanupPending) required.add(index)
history.sort((a, b) => (updatedAt(b) ?? createdAt(b)) - (updatedAt(a) ?? createdAt(a)))
for (const index of history.slice(0, Math.max(0, LIMIT - required.size))) required.add(index)
```

### Applied in this rebuild
- `TRANSFER_HISTORY_LIMIT = 200`
- `retainTransferHistory()` keeps `running` / `paused` tasks unconditionally,
  then fills the remaining slots with the newest `done` tasks from the
  newest-first array.
- Transfer view initialises and adds tasks through that function and displays
  `n / 200`.

---

## 4. Interface preferences

`normalize_ui_preferences` at **`0x19e3d90`** is the gate every saved
preference passes through. The useful constants:

### UI zoom
- Default **100** (`cmp eax, 0x64` at `0x19e3f5c`).
- Lower bound **80** (`0x50`), upper bound **200** (`0xc8`):

```
0x19e3fc0  cmp eax, 0x51
0x19e3fc3  mov ecx, 0x50
0x19e3fc8  cmovge ecx, eax
0x19e3fcb  cmp ecx, 0xc8
0x19e3fd1  mov eax, 0xc8
0x19e3fd6  cmovl eax, ecx
0x19e3fd9  mov [rsi+0x758], eax
```

- The settings UI offers 5 % steps (renderer constant
  `UI_ZOOM_PERCENT_STEP`); the binary clamp itself is continuous.

### Theme
- Default/fallback theme id is the 13-character **`fileterm-dark`**
  (`0x19e4208` writes `fileterm-dark` when the stored id is not recognised).
- `app_get_ui_preferences` (`0x19da500`) builds the default with **`dark`**
  and calls `default_theme_config_for_variant("dark", 4)`.
- Base colour variant: accepted `clean` (5), `classic` (7), `material` (8);
  unknown values fall back to **`classic`**.
- Tab-bar layout: accepted `single-row` (10) and `host-groups` (11); unknown
  values fall back to **`single-row`**.

### Saved custom themes
- At most **63** themes are accepted: the loop keeps appending while
  `index <= 0x3e` (`cmp rbx, 0x3e` at `0x19e65ec`).
- Name: trimmed, then length must be **1–128** (`cmp rax, 0xff` /
  `cmp rax, -0x80` checks at `0x19e628b`).
- Empty names are dropped.

### Other bounded lists
- `overviewSectionOrder` accepts at most **60** entries (byte length `0x3c` at
  `0x19e445e`).
- `app_set_command_send_preferences` (`0x19edab0`) takes at most **200**
  selected tab ids (`mov … 0xc8` before the collector).
- Local terminal shell mode: `none` (default), `auto`, `enter`.
- Preferences file: **`ui-preferences.json`** (19 characters, length `0x13`
  at `0x19da500`).
- Command send preferences file: **`command-send-preferences.json`**
  (29 characters, length `0x1d` at `0x19edab0`).

### Terminal font (renderer-only, not a native function)
The original renderer stores per-profile font sizes in
`apps/tauri/src/renderer/app/terminal-font-size-store.ts`:

```
TERMINAL_DEFAULT_FONT_SIZE = 12
TERMINAL_MIN_FONT_SIZE = 8
TERMINAL_MAX_FONT_SIZE = 28
```

These are marked **source-level**, not recovered from a native address. The
rebuild now uses 12 px default and the 8–28 px range.

---

## 5. Log levels

`LogLevel::parse` at **`0x20b4320`**:

1. Trims whitespace.
2. ASCII-uppercases the input (the vectorised `paddb`/`pcmpeqb` loop is a
   case-folding loop).
3. Accepts exactly **`TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`**.
4. Anything else is rejected; the app's message is
   `诊断日志级别无效，仅支持 TRACE/DEBUG/INFO/WARN/ERROR`.

### Applied in this rebuild
- `LOG_LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR']` is the single
  source for the terminal's level chips, the ALL toggle and the settings
  selector. `normalizeLogLevel()` exposes the case-insensitive parse rule.

---

## 6. What was not recovered

These are still demo/UI decisions and are **not** claimed as original rules:

- There is no native log-filter function in the binary. Text/regex filtering
  and highlighting live in the WebView renderer, so the rebuild keeps its own
  JavaScript filter (case-insensitive regex, escaped literal text).
- The original's default SSH port (22) and connection timeout (15 s) were not
  located as a single native default function; the dialog keeps 22 as the
  conventional SSH port and 15 s as a UI value. Only keepalive values above
  are binary-backed.
- Transfer retry/backoff scheduling and SFTP chunk size were not needed by the
  current demo and were not decompiled.
- There is no real SSH/SFTP transport in the browser build; connections, file
  listings and log lines remain deterministic demo data.

---

## 7. Changes made for this pass

| File | Change |
|---|---|
| `src/mechanics.ts` | **new** — all binary-derived constants and the helper formulas |
| `src/App.tsx` | history loaded/saved through `normalizeCommandHistory`; new commands through `appendCommandHistory`; font clamped to 8–28 |
| `src/components/Terminal.tsx` | level list from `LOG_LEVELS`; dock shows newest 40 of up to 500; rule footer |
| `src/components/Transfer.tsx` | tasks initialised/added through `retainTransferHistory`; shows `n / 200` |
| `src/components/Settings.tsx` | font range 8–28 default 12; history retention replaced by the 500/40 + blank/dedupe rules; keepalive enabled/interval/max-misses with 5–3600 and 1–32 clamps; log levels from the shared list |
| `dist/` | rebuilt with `npm run build` |

Verification: `npm run build` (tsc + Vite) succeeds; output is
`dist/index.html` + `dist/assets/index-*.js|css`.
