# FileTerm / DebugInSSH — mechanics recovered from the original binary

This document records the **real values, formulas and rules** recovered by
decompiling the original `/bin/fileterm`, the address of the native function
each one came from, and how the rebuilt screens use it. `app/src/mechanics.ts`
contains the same numbers as constants and helpers; the UI reads them instead of
inventing demo values.

## What was analysed

| | |
|---|---|
| Target | `/bin/fileterm` |
| Format | ELF 64-bit PIE, x86-64, Rust + Tauri 2 + WebKitGTK |
| SHA-256 | `d719a114a8223cac53477ed2244356987bbcb947d0ccfc42f8b34a346bd32820` |
| Size | 71,831,664 bytes |
| Session mode | **Deep mode** (`analysis_mode: deep`, clean room off) |
| Execution | **None.** The original was not run; only strings, references, disassembly and pseudo-C were read. |

### How the readings were produced

Every function below was opened with `core_target_open` → `native_strings_find`
(to locate the setting names and messages) → reference/caller lookup →
`native_function_pseudocode`, and the constants that matter were re-checked with
`native_function_disassemble` or `native_instruction_show`.

Deep mode was requested and `core_target_open` was run again for this pass, but
Ghidra still could not open this particular binary: every decompile result
carries `deep_engine_unavailable` (“Ghidra's analysis failed … the built-in
decompiler is less exact”). The pseudo-C below therefore comes from Craft
Anything's built-in clean-room lifter. Where a number or comparison decides a
rule it was confirmed in the disassembly, and the relevant instruction is quoted
below. The monitoring and font-weight functions were read in this pass with
`native_strings_find` → `native_function_pseudocode`, then checked with
`native_function_disassemble` / `native_bytes_show`. Addresses are virtual
addresses in the unrelocated PIE image.

### This pass (terminalRenderer and updateChannel)

This pass re-opened the original `/bin/fileterm` with `core_target_open`, located
the preference names with `native_strings_find` (`terminalRenderer` at
`0x3f3c20`; `updateChannel` at `0x403494`, inside the `UiPreferences` key table
that starts at `0x402e60`), followed the references into the `UiPreferences`
serializer (`0x198a390`) and the two preference readers
(`app_get_ui_preferences` `0x19da500`, `normalize_ui_preferences` `0x19e3d90`),
and read each one with `native_function_pseudocode`, waiting for every result.
Two preference fields the earlier passes had not covered are now documented and
implemented:

- **`terminalRenderer`** (`UiPreferences +0x30`): default **`webgl`**, accepted
  values exactly **`webgl`** / **`dom`**, anything else rewritten to **`dom`**.
- **`updateChannel`** (`UiPreferences +0x5a8`): default **`beta`**, accepted
  values exactly **`beta`** / **`stable`**, anything else rewritten to
  **`beta`**.

The pass also found that **`filePanelRememberRatio`** (`+0x765`) is serialized
as a **bool**, not a number. The exact instructions, field offsets and the
rebuild changes are in §26; the settings are in `src/mechanics.ts`,
`src/components/Settings.tsx`, `src/components/Terminal.tsx` and
`src/components/TopBar.tsx`, and `npm test` (47/47) plus `npm run build` pass
afterwards.

### Latest pass (overview section model)

The newest decompilation pass decoded the overview page's section model, which
the earlier passes had not recovered: the four visibility booleans and the
section-order vector in `UiPreferences`, their defaults, and the filter /
dedupe / append normalizer. The functions and field offsets are recorded in
§16. This pass also added the 快速操作 grid and the 全部连接 section to the
rebuilt overview, and verified the ordering, hiding and normalization rules in
a browser.

### Newest pass (transfer retry policy)

The newest pass reopened the directory-transfer loop that the earlier audits had
left as a gap: `run_directory_transfer` (`0x1cef170`) and its inline
`sleep_transient_backoff` future (`0x1cf2650`), plus the conflict-policy
resolver (`0x19e7090`) and `prepare_conflict_task` (`0x1a048a0`). It recovered a
complete retry rule — **at most 2 retries, waiting 1 s then 4 s** — and
confirmed that an absent conflict policy normalises to the “skip” variant. The
rule and the exact instructions are in §17; the rebuild now retries failed
transfers with that delay and shows the attempt on the task card.

### Newest pass (UiPreferences byte map and keepalive zero-interval)

This pass reopened the preference serializer/deserializer and the keepalive
resolver. It recovered the complete default map for the last 19 bytes of
`UiPreferences` (including `diagnosticLogDefaultsVersion = 2` and the
`autoCheckUpdates` / `showMacosMenuBarIcon` booleans), and found one real
edge case after re-reading the disassembly: a keepalive interval of **0**
disables the policy even when the enabled flag is true, because the original
stores the `-1` sentinel. Both are now in the build; details and instruction
quotes are in §18.

### Newest pass (command templates and folders)

This pass opened the native command-template store behind the rebuilt
命令管理器: `render_command_template` (`0x19e29b0`), `create_command_template`
(`0x2170c20`), `delete_command_template` (`0x2171f80`), the folder creators /
updaters / deleter (`0x216b7c0`, `0x216d7b0`, `0x216c9f0`) and
`heal_command_templates` (`0x216e2e0`). It recovered the `[p#N]` placeholder
grammar, the record fields and defaults (`command-template` / `command-folder`,
`order` = Unix epoch milliseconds, `parentId` root = `""`,
`appendCarriageReturn` default true), and the delete-folder rule that moves
children up one level. Details and instruction quotes are in §20; the rebuild
now uses a real folder record plus a parameter dialog.

### Newest pass (diagnostic log categories)

This pass opened the native diagnostic-logging model behind the rebuilt
Settings → 诊断与更新 block: the `LogCategory` enum and its name matcher, the
14-entry default table, the preference packer, the normalizer and the legacy
migration. It recovered all 14 category ids, the fact that they default to
**off**, the 14-bit mask layout, and the old `0x3feb` defaults that version 2
resets once. Details and instruction quotes are in §23; the rebuild now shows
the 14 toggles, persists them and exports them in the personal profile.

### This pass (audit, then rebuild)

The functions that decide the values used by the rebuilt screens were opened
again and read end to end with `native_function_pseudocode`; every call was
waited for before the build was touched. The re-read set was:

```
0x19cb650  KeepalivePolicy::from_profile
0x19c4070  ReconnectPolicy::from_profile
0x19c4260  ReconnectPolicy::delay_for_attempt
0x19e3d90  normalize_ui_preferences
0x19ffd30  is_supported_idle_lock_minutes
0x1a1ed70  <SshConnectionDefaults as Default>::default
0x19ed450  monitoring_enabled_for_profile
0x1a04e00  prune_transfer_history
0x1a04ae0  retained_task_indexes
0x19ede90  app_set_terminal_command_history
0x19ed670  app_get_command_send_preferences
0x19edab0  app_set_command_send_preferences
```

The numbers matched the document, with one real exception: the command-send
scope is **`selected-ssh`**, not `selected` — the setter compares 12 bytes
(`"selected"` + `"-ssh"`) at `0x19edbff`. That is corrected in §7 and in
`mechanics.ts`. Two wiring gaps were also found and fixed in the build: the
saved terminal font size/weight were never written to the CSS variables the
stylesheet reads, and the scope constants were wrong. Details in §14.

### Functions used as evidence

| Address | Symbol | What it establishes |
|---|---|---|
| `0x19ede90` | `fileterm_lib::commands::app_set_terminal_command_history` | history file name, `take(0x1f4)`, blank filter |
| `0x1e93120` | the inlined collector for that command | `str::trim_matches(char::is_whitespace)` then drop empty |
| `0x19ed940` | `app_get_terminal_command_history` | file is a JSON **array**; malformed entries are filtered out |
| `0x19cb650` | `<KeepalivePolicy>::from_profile` | keepalive keys, defaults, 5–3600 s / 1–32 clamps |
| `0x19c4070` | `<ReconnectPolicy>::from_profile` | reconnect keys, 250–300000 ms delay range, 30 s / 300 s bounds |
| `0x19c4260` | `<ReconnectPolicy>::delay_for_attempt` | exponential backoff formula, exponent cap 8, max-delay cap |
| `0x19de160` | `default_reconnect_mode` | literal default mode `none` |
| `0x1a0fd30` | `fileterm_lib::sessions::reconnect::port_from_profile` | port read and 1–65535 validation |
| `0x1a0fde0` | `seconds_from_profile` | seconds fields: default when absent, reject above caller max |
| `0x1a04e00` | `prune_transfer_history` | prune trigger 201, settle at 200, release finished payloads |
| `0x1a04ae0` | `retained_task_indexes` | which transfer tasks survive pruning |
| `0x1cef170` | `run_directory_transfer` (closure) | retry loop, `retryAttempt` at `+0x1fc`, permanent/transient split, final summary |
| `0x1cf10df` | inline check inside `0x1cef170` | `retryAttempt > 2` → give up, i.e. 2 retries |
| `0x1cf17d0` | inline backoff inside `0x1cef170` | `2^(2×(attempt−1))` seconds, `Duration { secs, nanos: 0 }` |
| `0x1cf2650` | `sleep_transient_backoff` future | suspends for the computed `Duration`; no fixed constant of its own |
| `0x19e7090` | `commands::transfer_conflict_policy` | parses `conflictPolicy`; absent → variant 2 |
| `0x1a048a0` | `transfers::prepare_conflict_task` | variant 2 produces no conflict task (skip) |
| `0x19e3d90` | `normalize_ui_preferences` | zoom 80–200, theme/tab/shell fallbacks, 63 saved themes |
| `0x198a390` | `UiPreferences::serialize` | field order; `terminalRenderer` key and value offset; `filePanelRememberRatio` is a bool |
| `0x3f3c20` | `"terminalRenderer"` key string | 16-byte key read by the serializer at `0x198a4ad` |
| `0x19da6ce` | `app_get_ui_preferences` | default `terminalRenderer` = `webgl` |
| `0x19e3ed7` / `0x19e3f15` | `normalize_ui_preferences` | accept `webgl`, rewrite every other value to `dom` |
| `0x19da781` | `app_get_ui_preferences` | default `updateChannel` = `beta` |
| `0x19e42d8` / `0x19e42f2` / `0x19e4338` | `normalize_ui_preferences` | accept `beta`/`stable`, rewrite every other value to `beta` |
| `0x198b6b9` | `UiPreferences::serialize` | `filePanelRememberRatio` (`+0x765`) goes through `serialize_entryeb` (bool) |
| `0x19da500` | `app_get_ui_preferences` | default preferences: 100 % zoom, `fileterm-dark`, `classic`, `single-row` |
| `0x20b4320` | `<LogLevel>::parse` | exactly TRACE/DEBUG/INFO/WARN/ERROR, case-insensitive |
| `0x19ed670` | `app_get_command_send_preferences` | no-file default: scope `current`, rememberSelections false; invalid stored scope falls back to `current` |
| `0x19edab0` | `app_set_command_send_preferences` | 200 selected tabs, scope strings `selected-ssh` / `current` / `all-ssh`, file `command-send-preferences.json` |
| `0x1a1ed70` | `<SshConnectionDefaults>::default` | monitoring defaults: interval 1 s, empty-password off, exec on, monitoring on; two metric lists |
| `0x19f1e90` | `resolve_profile_with_connection_defaults` | which keys are injected into a profile and the JSON types |
| `0x19f13d0` | `default_resource_monitoring_metrics` | the exact 7 metrics enabled by default |
| `0x19f1d60` | `default_resource_monitoring_metric_order` | the exact 11-metric display order (GPU included) |
| `0x19ed450` | `monitoring_enabled_for_profile` | when monitoring is on: type/deviceMode/exec-channel/resource-monitoring precedence |
| `0x2789ca0` | `ssh_config::resolve_route_into` | route builder; **at most 8 Jump Hosts**, cycle rejection |
| `0x27892b0` | `ssh_config::resolve_route` | thin wrapper over `resolve_route_into` |
| `0x2789500` | `ssh_config::parse_jump_spec` | `ssh://`, `user@`, `host:port`, `[ipv6]:port` grammar |
| `0x2786770` | `ssh_config::parse_port` | decimal u16 port; leading `+`/`-` rejected |
| `0x2965250` | `proxies::proxy_usage_info` | map of proxy name → number of referencing connections |
| `0x19ffd30` | `security::is_supported_idle_lock_minutes` | exact idle-lock minute set (jump table + bit mask) |
| `0x19ffa80` | `security::normalize_config` | unsupported idle-lock values normalise to 0 |
| `0x19fe740` | `security::read_config_at` | absent security config defaults to 0 / lock off |
| `0x19e7350` | `app_get_security_settings` | stored security config → IPC settings shape |
| `0x19e7770` | `app_set_security_settings` | validates/normalises the incoming security config |
| `0x292fe50` | `backup_crypto::validate_password` | lock password: ≥ 8 chars, upper + lower case |
| `0x2170c20` | `profile_ops::create_command_template` | quick-command JSON shape and defaults |
| `0x19e29b0` | `commands::render_command_template` | `[p#N]` regex, 1-based substitution, out-of-range tokens kept |
| `0x2171f80` | `profile_ops::delete_command_template` | removes the matching id from commands.json and saves |
| `0x216b7c0` | `profile_ops::create_command_folder` | folder type/id/parentId/order/name defaults |
| `0x216d7b0` | `profile_ops::update_command_folder` | patch merge keeps unspecified fields |
| `0x216c9f0` | `profile_ops::delete_command_folder` | children with the deleted parentId are reparented |
| `0x216e2e0` | `profile_ops::heal_command_templates` | missing `command` / `appendCarriageReturn` are patched |
| `0x2311ea0` | `commands::app_execute_command_template` closure | reads `appendCarriageReturn`, renders, sends terminal input |

---

## 1. Command history

### Persistence

- File: **`command-history.json`** — the 20-character path (`0x14`) is passed
  at `0x19ede90` and its getter at `0x19ed940`.
- Shape: a JSON **array** of `TerminalCommandHistoryEntry`. The getter accepts
  only serde tag `4` (array), converts it to a value vector and then
  filter-maps each element into an entry. The type metadata names the fields
  **`command`** and **`createdAt`**.

### Rule: trim, reject blank, cap 500

At `0x19ede90` the length is multiplied by the 32-byte entry size and the
collector is called with the immediate `0x1f4`:

```
0x19ee0a8  mov  … , 0x1f4        ; 500
```

The collector at `0x1e93120` calls
`str::trim_matches(char::is_whitespace)` and only keeps an entry when the
trimmed byte length is non-zero; the same 500 counter stops the loop. There is
**no dedupe and no expiry in the backend**.

### Rule: newest command wins in the UI

The original renderer (`terminal-dock.tsx`, `HISTORY_LIMIT = 40`) prepends the
sent command, removes entries with the same exact text, then slices to 40
before persisting. So the file can hold 500 entries; the terminal dock shows and
submits the newest 40, one per exact command.

### Applied in this rebuild

`COMMAND_HISTORY_LIMIT = 500`, `COMMAND_HISTORY_UI_LIMIT = 40`,
`COMMAND_HISTORY_FILE = 'command-history.json'`.
`normalizeCommandHistory()` trims, drops blanks, keeps one entry per exact
command (newest wins) and caps at 500; `appendCommandHistory()` reapplies it.
`Terminal.tsx` renders the newest 40 and shows `mm / total`.

---

## 2. SSH keepalive

`KeepalivePolicy::from_profile` at **`0x19cb650`** reads three keys:

```
keepaliveEnabled           (16 bytes)
keepaliveIntervalSeconds   (24 bytes = 0x18)
keepaliveMaxMisses         (18 bytes = 0x12)
```

| Key | Default | Accepted / clamp |
|---|---|---|
| `keepaliveEnabled` | `true` (`mov bpl, 1`) | boolean |
| `keepaliveIntervalSeconds` | `30` (`0x1e`) | `max(value, 5)` then `min(…, 3600)` → **5–3600 s** |
| `keepaliveMaxMisses` | `3` | `0` falls back to `3`; `min(value, 32)` → **1–32** |

The disassembly is explicit:

```
0x19cb6c1  cmp rcx, 6          ; interval lower bound 5
0x19cb6ce  cmp rax, 0xe10      ; 3600 upper bound
0x19cb70f  cmp rcx, 0x20       ; 32 max misses
0x19cb71e  mov eax, 3          ; fallback
```

Returned policy layout: `[0] = maxMisses`, `[8] = intervalSeconds`,
`[0x10] = -1` when disabled and `0` when enabled. That `-1 / 0` sentinel is a
real value, not a UI convention.

### Applied in this rebuild

`resolveKeepalive()` implements the same clamps and sentinel; Settings →
连接默认 edits enabled / interval / max misses and shows the effective policy.

---

## 3. SSH reconnect and exponential backoff

This section is new in this pass. The reconnect policy is a separate native
type from keepalive and is read by `ReconnectPolicy::from_profile` at
**`0x19c4070`**. The three key lengths in the disassembly identify the fields:

```
0x19c4084  lea rdi, [0x13fbd9c] ; len 0x14 = 20  -> reconnectMaxAttempts
0x19c40c5  lea rdi, [0x13fbdb0] ; len 0x17 = 23  -> reconnectInitialDelayMs
0x19c412e  lea rdi, [0x13fbdc7] ; len 0x13 = 19  -> reconnectMaxDelayMs
```

### Attempts

- `reconnectMaxAttempts` is read as a u64 and accepted only when the upper 32
  bits are zero (`shr rax,0x20; sete`), so the stored field is a **u32**.
- `0` attempts means **reconnect disabled** — the final enable flag is
  `(fits_u32 && attempts != 0)` (`test r15d,r15d; setne dl; and r12b,dl`).

### Initial delay

- Default **2000 ms** (`mov r13d, 2` seconds at `0x19c40da`).
- When supplied, the value is milliseconds and is clamped:

```
0x19c40f5  cmp rax, 0xfb        ; 251
0x19c40fb  mov ecx, 0xfa        ; max(value, 250)
0x19c4104  cmp rcx, 0x493e0     ; 300000
0x19c410b  mov eax, 0x493e0     ; min(..., 300000)
```

→ **250–300000 ms**, default 2000 ms. The function stores seconds + nanoseconds.

### Max delay

- Hard ceiling **300000 ms** (`0x493e0`); a supplied value is also raised to at
  least the initial delay:

```
0x19c41d8  cmp rax, 0x493e0
0x19c41e3  cmovb rdx, rax       ; value if < 300000
0x19c41e7  cmp rax, rcx         ; rcx = initial delay in ms
0x19c41ea  cmovb rdx, rcx       ; never below the initial delay
```

- When the key is absent the default is **`max(initialDelay, 30 s)`**
  (`0x19c4156  cmp r13, 0x1e`), with the branch that preserves an exact 300 s.

### Formula: `delay_for_attempt` at `0x19c4260`

```
n     = min(attempt - 1, 8)          ; attempts are 1-based
delay = initialDelay * 2^n           ; seconds + nanoseconds
delay = min(delay, maxDelay)         ; cap
```

The disassembly:

```
0x19c4262  sub esi, 1
0x19c4268  cmp esi, 8
0x19c4270  cmovb ecx, esi            ; clamp exponent to 8
0x19c4273  mov eax, 1
0x19c4278  shl eax, cl
0x19c427a  mul qword ptr [rdi+8]     ; initial delay
…
0x19c42b3  cmp r8d, 0xffffffff
0x19c42d6  cmovne r8d, ecx           ; use max delay when exceeded
0x19c42da  cmovne rsi, rax
```

So the sequence is `initial, 2×, 4×, 8× …` capped at 256× the initial delay and
at maxDelay.

### Default mode

`default_reconnect_mode` at **`0x19de160`** allocates `none`
(`mov dword [rax], 0x656e6f6e`). A new profile therefore starts with reconnect
**off**; it only turns on when `reconnectMaxAttempts > 0` is supplied.

### Applied in this rebuild

`mechanics.ts` exports `RECONNECT_MODE_DEFAULT = 'none'`,
`RECONNECT_INITIAL_DELAY_DEFAULT_MS = 2000`,
`RECONNECT_INITIAL_DELAY_MIN_MS = 250`,
`RECONNECT_INITIAL_DELAY_MAX_MS = 300000`,
`RECONNECT_MAX_DELAY_CEILING_MS = 300000`,
`RECONNECT_MAX_DELAY_FLOOR_MS = 30000`,
`RECONNECT_BACKOFF_EXPONENT_CAP = 8`, plus `resolveReconnectPolicy()`,
`reconnectDelayMs()` and `reconnectBackoff()`.

Settings → 连接默认 has a new **自动重连** block: off by default (the native
`none`), attempts, initial delay presets and a max-delay choice, with the first
four computed delays shown as a backoff sequence. The connection dialog’s
advanced section states that auto-reconnect defaults to `none`.

---

## 4. Endpoint fields

### Port

`port_from_profile` at **`0x1a0fd30`**:

```
0x1a0fd44  lea rdi, [key "port"] ; 4 bytes
0x1a0fd8f  mov rcx, rax
0x1a0fd92  sub rcx, 1
0x1a0fd96  cmp rcx, 0xfffe       ; accept only 1 ..= 65535
```

- When the key is absent, the function returns a caller-supplied default
  register (`bp`); there is **no single native `22` constant** in this helper.
- Port `0` and anything above `65535` are rejected, not clamped.

`normalizePort(value, fallback)` in the rebuild reproduces
`1..=65535` and otherwise returns the type fallback (SSH 22, Telnet 23, FTP 21 —
those three numbers are UI conventions, clearly marked as such in the code).
Both the connection dialog and Settings’ default-port field use it.

### Other seconds fields

`seconds_from_profile` at **`0x1a0fde0`** is the shared read for `*Seconds`
settings: it takes the key, a default and an upper bound as arguments; an
absent key returns the default, and a supplied value above the bound trips the
debug assertion instead of being silently clamped. This is why keepalive has
its own explicit clamp above while generic seconds fields do not.

---

## 5. Transfer journal

`prune_transfer_history` at **`0x1a04e00`** runs only when
`len >= 0xc9` (**201**), then rebuilds the vector with
`retained_task_indexes` (`0x1a04ae0`).

`retained_task_indexes` implements:

1. **Always keep** a task whose status is not `done` / `failed` / `cancelled`,
   or whose `resumable` or `cleanupPending` flag is set.
2. Collect finished tasks as `(index, timestamp)` where the timestamp is
   `updatedAt` falling back to `createdAt`.
3. Sort and take the newest `200 − required` of them.
4. Return the surviving indices.

The caller then, for finished tasks that are not resumable / cleanup-pending,
drops manifest entries and chunk vectors:

```
0x1a04fbf  cmp byte ptr [r15+0x2a0], 1   ; resumable?
0x1a04fd0  cmp byte ptr [r15+0x2a1], 0   ; cleanupPending?
```

and shrinks the vector when `capacity > 2 × len` (`0x1a050e7`).

### Applied in this rebuild

`TRANSFER_HISTORY_LIMIT = 200`, `TRANSFER_HISTORY_PRUNE_AT = 201`.
`retainTransferHistory()` keeps running/paused tasks unconditionally, then
fills the remaining slots with the newest finished tasks. Transfer view shows
`n / 200`.

---

## 6. Interface preferences

### Defaults from `app_get_ui_preferences` (`0x19da500`)

The no-file branch constructs the default `UiPreferences` in place. The final
stores are:

```
*(u32 *)(r12+0x738) = 0
*(u64 *)(r12+0x758) = 0x101019000000064
```

Little-endian at `+0x758`: `u32 uiZoomPercent = 0x64 = 100`, then a `u16`
at `+0x75c` = `0x190 = 400`, then two `u8 = 1`. That u16 is normalised to
exactly three values:

```
0x19e3e24  movzx eax, word ptr [rbx+0x75c]
0x19e3e2b  cmp eax, 0x190     ; 400
0x19e3e30  cmp eax, 0x1f4     ; 500
0x19e3e38  cmp eax, 0x258     ; 600
0x19e3e40  else -> 0x190      ; fallback 400
```

That u16 is **`terminalFontWeight`**, one of the `UiPreferencesInput` fields
named in the serialization table at `0x402e60` (the same blob names
`terminalFontWeight` next to `localTerminalShellPreferencesInput`). The values
are CSS font weights, not percentages: **400 / 500 / 600**, default **400**.
`normalize_ui_preferences` rewrites every other value to 400 rather than
rounding it to a neighbour. The rebuild exposes exactly the three presets
(常规 / 中等 / 半粗) and applies the value as `--term-weight` to log lines and
the command input.

The default theme id built at `0x19da500` is **`fileterm-dark`** (13 bytes),
the variant is **`classic`**, and the tab-bar layout is **`single-row`**.

### Zoom

`normalize_ui_preferences` at **`0x19e3d90`**:

- default **100** (`0x64`).
- lower bound **80** (`0x50`), upper bound **200** (`0xc8`):

```
0x19e3fc0  cmp eax, 0x51
0x19e3fc3  mov ecx, 0x50
0x19e3fc8  cmovge ecx, eax
0x19e3fcb  cmp ecx, 0xc8
0x19e3fd1  mov eax, 0xc8
0x19e3fd6  cmovl eax, ecx
0x19e3fd9  mov [rsi+0x758], eax
```

The clamp itself is continuous; the settings UI offers 5 % steps
(`UI_ZOOM_PERCENT_STEP`), which is a renderer constant.

### Terminal font weight

`app_get_ui_preferences` writes one 64-bit constant over `+0x758`:

```
0x19da500  mov rax, 0x101019000000064
0x19da500  mov [r12+0x758], rax
```

Little-endian that is `u32 uiZoomPercent = 0x64 = 100`, then
`u16 terminalFontWeight = 0x190 = 400`. `normalize_ui_preferences` accepts only:

```
0x19e3e24  movzx eax, word ptr [rbx+0x75c]
0x19e3e2b  cmp eax, 0x190     ; 400
0x19e3e30  cmp eax, 0x1f4     ; 500
0x19e3e38  cmp eax, 0x258     ; 600
0x19e3e40  else -> 0x190      ; reset to 400
```

So the rule is **400 / 500 / 600 only, default 400, otherwise 400**. It is a
CSS font weight applied to the terminal text (`--term-weight`).

### Theme and tab layout

- Unknown theme ids fall back to the 13-byte **`fileterm-dark`**
  (`0x19e41e0` writes it).
- Accepted base variants include `clean` (5), `classic` (7), `material` (8);
  unknown variants fall back to **`classic`**.
- Tab-bar layout accepts `single-row` (10) and `host-groups` (11); anything
  else falls back to **`single-row`**.
- `terminalRenderer` (`+0x30`) accepts exactly **`webgl`** and **`dom`**;
  the fresh default is **`webgl`**, but an unknown/missing value is rewritten
  to **`dom`** (see §26). The comparison is exact and case-sensitive.
- `updateChannel` (`+0x5a8`) accepts exactly **`beta`** and **`stable`**;
  the default and the fallback are both **`beta`** (see §26).
- `filePanelRememberRatio` (`+0x765`) is a **bool** (default true), not a
  ratio number: the serializer at `0x198b6b9` calls `serialize_entryeb`.
- The prefs file name is **`ui-preferences.json`** (19 bytes, `0x13`).

### Saved custom themes

- At most **63** themes: `0x19e65ec  cmp rbx, 0x3e` + `jle` keeps indices
  0–62.
- The name is trimmed; the length guard is
  `0x19e628b  lea rax,[r12-0x81]` / `0x19e6293  cmp rax,-0x80`, i.e. accepted
  lengths are **1–128** (empty names are dropped).

### Other bounded lists

- `app_set_command_send_preferences` (`0x19edab0`) takes at most **200**
  selected tab ids (`stack_30 = 0xc8`) and writes
  **`command-send-preferences.json`** (29 bytes, `0x1d`). The accepted send
  scopes are **`selected`**, **`current`** and **`all-ssh`**.
- Local terminal shell mode: **`none`** (default), `auto`, `enter`; any other
  value is normalised to `none`.
- Terminal font sizes are renderer-only
  (`terminal-font-size-store.ts`): default **12**, range **8–28**.

### Applied in this rebuild

- `UI_ZOOM_DEFAULT = 100`, min 80, max 200, step 5; `clampUiZoom()`.
- `DEFAULT_THEME_ID = 'fileterm-dark'`, `DEFAULT_THEME_VARIANT = 'classic'`,
  `DEFAULT_TAB_BAR_LAYOUT = 'single-row'`, `SAVED_THEMES_LIMIT = 63`,
  `SAVED_THEME_NAME_MAX = 128`.
- Terminal font default 12, range 8–28 (`clampTerminalFont()`).
- **Applied to the page:** `App.tsx` writes the saved, clamped values to
  `--term-font` (px) and `--term-weight` on `<html>`; `.log-line`,
  `.command-input` and the history list read those variables. Before this pass
  the settings were persisted but never reached the stylesheet, so changing
  them had no visible effect.

---

## 7. Log levels and command-send scopes

`LogLevel::parse` at **`0x20b4320`** trims the input, ASCII-uppercases it
(the `paddb/pminub/pcmpeqb` loop is a case-fold), then compares the byte length:

```
len 4 -> INFO  (0x4f464e49) or WARN (0x4e524157)
len 5 -> TRACE (0x43415254 + 0x45)
         DEBUG (0x55424544 + 0x47)
         ERROR (0x4f525245 + 0x52)
anything else -> rejected
```

The application message is
`诊断日志级别无效，仅支持 TRACE/DEBUG/INFO/WARN/ERROR`.
`normalizeLogLevel()` exposes exactly this rule.

`CommandSendPreferences` is written by `app_set_command_send_preferences`
(**`0x19edab0`**) and read by `app_get_command_send_preferences`
(**`0x19ed670`**).

The scope test at `0x19edae6`–`0x19edc1c` is byte-exact:

```
0x19edae6  mov eax, 0x72727563    ; "curr"
0x19edaef  mov ecx, 0x746e6572    ; "ent"        -> "current"   (7)
0x19edafd  mov eax, 0x2d6c6c61    ; "all-"
0x19edb06  mov ecx, 0x6873732d    ; "-ssh"       -> "all-ssh"   (7)
0x19edbff  mov rax, 0x64657463656c6573 ; "selected"
0x19edc12  xor rcx, 0x6873732d          ; "-ssh"   -> "selected-ssh" (12)
```

So the accepted values are **`selected-ssh`**, **`current`** and **`all-ssh`**.
The earlier reading of `selected` was wrong: the setter's first branch requires
length **12**, and the second four bytes are compared to `-ssh`.

`selectedTabIds` is filtered and then capped with
`mov qword ptr [rsp+0x30], 0xc8` (**200**) at `0x19edb40`. The preference file is
**`command-send-preferences.json`** (29 bytes, `0x1d`, passed at `0x19edbdb`).

The getter's no-file branch (`0x19ed7cf`) builds the literal **`current`** and
sets `rememberSelections = false`; when a stored scope is neither of the three,
it also rebuilds **`current`**. `SEND_SCOPE_DEFAULT = 'current'`,
`normalizeSendScope()` and the 200-id limit mirror that.

Settings → 终端字重 now shows a read-only **命令发送范围** reference with the
three native strings and the default; the values live in `mechanics.ts` so no
screen can drift back to the old `selected` spelling.

---

## 8. Resource monitoring defaults

### Struct defaults at `0x1a1ed70`

`<SshConnectionDefaults as Default>::default` builds two metric `Vec<String>`s
and then stores a fixed struct. The tail of the function is the exact value
table:

```
0x1a1ef66  mov qword ptr [rbx+0x60], 1
0x1a1efb1  mov dword ptr [rbx+0x68], 0x10100
```

`resolve_profile_with_connection_defaults` at **`0x19f1e90`** reads those same
offsets:

| Offset | Field | Default |
|---|---|---|
| `+0x60` | `resourceMonitoringIntervalSeconds` (u64 number) | **1 second** |
| `+0x68` | `useEmptyPassword` (bool) | **false** (`0x00`) |
| `+0x69` | `enableExecChannel` (bool) | **true** (`0x01`) |
| `+0x6a` | `enableResourceMonitoring` (bool) | **true** (`0x01`) |

The merge inserts a default as a JSON value only when the profile lacks the key;
an existing value wins. The same function proves reconnect/monitoring settings
are per-profile, resolved when a connection is opened, not global toggles.

### The 7 default metrics — `0x19f13d0`

`default_resource_monitoring_metrics` builds a **7-entry** list, in this exact
order (addresses resolved with `native_bytes_show`):

```
load      0x3fbe98   (4)
cpu       0x13fc799  (3)
memory    0x13fc79c  (6)
swap      0x3fc6c8   (4)
disk      0x3fed60   (4)
processes 0x13fc7a2  (9)
network   0x13fc7ab  (7)
```

### The 11-metric order — `0x19f1d60`

`default_resource_monitoring_metric_order` builds the full display order. It is
the 7 above plus the four GPU metrics, inserted between `disk` and `processes`:

```
load → cpu → memory → swap → disk → gpu → gpuMemory → gpuTemp → gpuPower →
processes → network
```

GPU strings: `gpu` `0x13fc7e6` (3), `gpuMemory` `0x13fc7e9` (9), `gpuTemp`
`0x13fc7f2` (14), `gpuPower` `0x3f9200` (8). The GPU metrics are in the order
but **not** in the default enabled set.

### When monitoring is enabled — `0x19ed450`

`monitoring_enabled_for_profile` is a strict precedence chain:

1. `type` must be the 3-byte string **`ssh`**; anything else returns false
   (`0x19ed47e`, `xor 0x7373` / `xor 0x68` over `s s h`).
2. `deviceMode == "network-device"` (14 bytes) returns false
   (`0x19ed4c1`; the key is `deviceMode` at `0x13fc60f`).
3. If `enableExecChannel` is present and a boolean **false**, return false
   (`0x19ed500`).
4. Otherwise return `enableResourceMonitoring` when present, and **true** when
   the key is absent or not a boolean (`0x19ed52a`, `mov al, 1` before the
   lookup).

No upper bound for the interval was found in these functions; only the 1-second
default and the positive-seconds read are claimed.

### Applied in this rebuild

`mechanics.ts` exports `MONITORING_DEFAULT_ENABLED`,
`MONITORING_DEFAULT_INTERVAL_SECONDS = 1`, `MONITORING_DEFAULT_METRICS` (the 7),
`MONITORING_METRIC_ORDER` (the 11), `MONITORING_METRIC_LABELS`,
`normalizeMonitoringMetrics()`, `normalizeMonitoringInterval()` and
`monitoringEnabledForProfile()`.

Settings → **连接默认** has a 资源监控 block that starts from the native defaults,
lets the interval be 1/2/5/10 s, and lists all 11 metrics as toggle chips in the
native order (GPU four off by default). The overview shows the live
`every Ns · n/11` summary, and the connection dialog's advanced section states the
default (`on · 1s · 7/11`) and the two disabling conditions.

---

## 9. SSH routes: Jump Hosts and jump specs

### At most 8 Jump Hosts

`fileterm_lib::services::ssh_config::resolve_route_into` at **`0x2789ca0`**
builds the ProxyJump route. Two independent guards enforce the same ceiling:

```
0x278a21c  mov  rax, [rsp+0x38]
0x278a221  cmp  qword ptr [rax+0x10], 8   ; current hop count
0x278a226  jbe  0x278a2cf                 ; <= 8 → keep going
0x278a22c  ...                            ; else → error

0x278a4dc  cmp  r12, 7                    ; index that would receive the next hop
0x278a4e0  jg   0x278a22c                 ; index 8 → too many
```

So hop indices 0–7 are accepted: **at most 8 Jump Hosts**. The 9th hop is an
error, not a clamp. The format string is at **`0x3d4961`**
(`SSH route supports at most … Jump Hosts`) and the number is formatted at run
time. A repeated host is rejected separately with
`SSH config ProxyJump contains a cycle at '…'` (**`0x3d6216`**).

### Jump spec grammar (`parse_jump_spec`, `0x2789500`)

1. optional `ssh://` prefix (compared as six bytes);
2. optional `user@` — everything before the last `@`;
3. host as either `[ipv6]` with optional `:port`, or `host` with optional
   `:port`;
4. the port goes through `parse_port` (**`0x2786770`**), which trims the text,
   rejects a leading `+` or `-`, requires decimal digits and checks that the
   value fits a **u16** (0–65535).

An empty host or empty user part is invalid.

### Applied in this rebuild

`mechanics.ts` exports `MAX_JUMP_HOSTS = 8`, `parseJumpHosts()` and
`normalizeJumpHost()` (optional `ssh://`, `user@`, bracketed IPv6, optional
port 0–65535). `ConnectionDialog` has a **跳板机（ProxyJump）** field in 更多设置,
shows `最多 8 跳 · 当前 n / 8`, names any unparsable entry, and blocks saving
when the list is invalid or longer than 8. Jump hosts are stored per connection
(`Connection.jumpHosts`).

---

## 10. Proxy deletion is refused while in use

`fileterm_lib::services::proxies::proxy_usage_info` at **`0x2965250`** walks the
saved profiles and builds a `HashMap<String, u32>` keyed by proxy name — the
number of connections referencing each proxy. The native refusal text at
**`0x3ccbbc`** is:

```
该代理正在被以下 {n} 个连接使用，请先解绑再删除；
```

A proxy with `n > 0` therefore **cannot be deleted**; the user has to unbind it
from those connections first. There is no cascade delete.

### Applied in this rebuild

`mechanics.ts` exports `proxyUsageCount()` and `proxyInUseMessage(n)` with the
exact wording. `Proxies` counts usage from the live connection list instead of a
static field, refuses the delete with that message, and only removes the proxy
when nothing references it. `ConnectionDialog` now has a proxy selector that
writes `Connection.proxyId`, so the count and the guard are real.

---

## 11. Idle auto-lock and security settings

This section is new in this decompilation pass. Security settings live in their
own config, separate from `UiPreferences`; `app_get_security_settings`
(**`0x19e7350`**) reads that config and returns `lockEnabled`,
`idleLockMinutes`, `hasLockPassword` and `hasBackupPassword` (the two password
values themselves are never returned).

### Default: auto-lock is off

`read_config_at` (**`0x19fe740`**) has a no-file branch that writes:

```
[r14]      = -1        ; "no password" marker
[r14+0x18] = -1        ; "no backup password" marker
[r14+0x30] = 0 (dword) ; idleLockMinutes = 0
[r14+0x34] = 0 (byte)  ; lockEnabled = false
[r14+0x38] = 0 (byte)  ; dirty flag
```

So a fresh security config has **`idleLockMinutes = 0`, lock disabled**. The
same 0 is reached when a stored value is not supported.

### Allowed minutes: the exact 13 values

`is_supported_idle_lock_minutes` at **`0x19ffd30`** is a two-part test:

```
0x19ffd32  cmp edi, 0x5a                 ; value <= 90?
0x19ffd39  lea rdx, [0x3fab7c]           ; 90-entry relative jump table
0x19ffd40  movsxd rcx, [rdx+rcx*4]
0x19ffd44  add rcx, rdx
0x19ffd47  jmp rcx
...
0x19ffd4a  add edi, -0x78                ; value >= 120 -> index = value - 120
0x19ffd4d  cmp edi, 0x3c                 ; up to 180
0x19ffd52  mov rcx, 0x1000000040000001
0x19ffd5c  bt rcx, rdi                   ; bits 0, 30, 60
```

Decoding the jump table at `0x3fab7c` (entries `0x016051e6` → accept,
`0x016051cd` → reject, added to the table base) gives **0, 1, 2, 3, 5, 10, 20,
30, 60, 90**; the 61-value bit mask adds **120, 150, 180**. The complete
supported set is therefore:

```
0  1  2  3  5  10  20  30  60  90  120  150  180   (minutes)
```

There is no nearest-value clamp. `normalize_config` (**`0x19ffa80`**) takes any
other number, writes **0** into the `idleLockMinutes` field and returns a
"changed" flag. The native error code when a caller submits an unsupported
value is `SECURITY_IDLE_LOCK_MINUTES_INVALID` (`0x13fc980`).

### Lock password rule

`backup_crypto::validate_password` (**`0x292fe50`**) is shared by the lock and
backup passwords. It returns:

- `1` when the password is shorter than **8 characters** (the length is counted
  in Unicode scalars, not bytes);
- after that it walks the scalars twice: one pass looks for `A`–`Z`
  (`esi += -0x41; cmp <= 0x19`) and one for `a`–`z`
  (`esi += -0x61; cmp <= 0x19`), then a third class check; a password missing
  either case class is rejected;
- `0xff` (valid) only when every check passes.

The user-facing format string at `0x3deca3` is `锁屏密码至少需要 {n} 个字符。`,
and the invalid-password marker is `SECURITY_LOCK_PASSWORD_REQUIRED`
(`0x13fc980`). Password values are stored under `security/lock-password` and
`security/backup-password`, separately from the JSON config.

### Applied in this rebuild

`mechanics.ts` exports `IDLE_LOCK_MINUTES_ALLOWED` (the 13 values above) and
`IDLE_LOCK_DEFAULT_MINUTES = 0`, and `normalizeIdleLockMinutes()` mirrors
`normalize_config`: anything outside the set becomes 0, never the nearest value.

Settings → **安全** offers exactly those 13 choices (关闭 / 1 / 2 / 3 / 5 / 10 /
20 / 30 / 60 / 90 / 120 / 150 / 180 分钟), persists the pick, shows the native
password rule, and has a **立即锁定** action. App runs an idle timer: after the
chosen number of minutes without pointer/key/wheel/touch activity it shows the
lock screen; 0 disables the timer. The web build has no system password store,
so the lock screen says so and unlocks with a button instead of pretending to
verify a password.

---

## 12. What was **not** recovered

These remain UI/demo decisions and are **not** claimed as original rules:

- **No native log-filter function.** Text/regex filtering and highlighting live
  in the WebView renderer, so the rebuild keeps its own JavaScript filter
  (case-insensitive regex, escaped literal text).
- **No fixed SSH port constant** in the native endpoint helper; the caller
  supplies the fallback and `port_from_profile` only validates `1..=65535`.
  The rebuild keeps 22/23/21 as type conventions and labels them as such.
- **No transfer concurrency or chunk-size setting** appeared in the strings or
  function names; `chunkLength` is a transfer-file identity field, and the
  actual SFTP chunk buffer is chosen by `russh-sftp`, not by a FileTerm
  constant. The retry policy *is* now decoded — see §17: at most 2 retries,
  `2^(2×(attempt−1))` seconds (1 s, then 4 s), with permanent errors skipped
  immediately.
- **No real SSH/SFTP transport in the browser build.** Connections, file
  listings and log lines remain deterministic demo data.

The overview section model (four `overviewShow*` booleans, `overviewSectionOrder`
and its normalizer) was decoded in the latest pass — see §16.

---

## 13. Changes made in earlier passes

| File | Change |
|---|---|
| `src/mechanics.ts` | added the monitoring rules from `0x1a1ed70` / `0x19f13d0` / `0x19f1d60` / `0x19ed450`: 1-second interval, 7 default metrics, 11-metric order, enable-precedence helper; added `TERMINAL_FONT_WEIGHTS = [400, 500, 600]` and `clampTerminalFontWeight()` from `0x19da500` / `0x19e3d90` |
| `src/App.tsx` | owns `fontWeight` and the monitoring settings, persists both, and sets `--term-weight` alongside `--term-font` |
| `src/components/Settings.tsx` | new 终端字重 group (400 / 500 / 600 only) and 资源监控 block (on by default, 1/2/5/10 s, 11 metric chips in native order, GPU off by default) |
| `src/components/Home.tsx` | overview shows the live `资源监控 · 每 Ns · n/11 项` line from the saved settings |
| `src/components/ConnectionDialog.tsx` | advanced section states the native monitoring default and disabling conditions, and uses `monitoringEnabledForProfile()` so Telnet/FTP show monitoring as unavailable |
| `src/styles.css` | `--term-weight` on log lines/command input; metric chip and font-weight styles |
| `src/mechanics.ts` | added `IDLE_LOCK_MINUTES_ALLOWED` (the 13 native values), `IDLE_LOCK_DEFAULT_MINUTES = 0` and `normalizeIdleLockMinutes()` mirroring `normalize_config` |
| `src/components/Settings.tsx` | new 安全 section: exact 13-value auto-lock picker, 立即锁定 action, native password rule |
| `src/App.tsx` | persists `idleLockMinutes`, runs the idle countdown, shows the lock screen after the chosen idle time |
| `src/styles.css` | lock-screen overlay styling |
| `dist/` | rebuilt with `npm run build` |
| `src/mechanics.ts` | added the reconnect policy, `reconnectDelayMs()` / `reconnectBackoff()`, `normalizePort()`, `PORT_*`, `TRANSFER_HISTORY_PRUNE_AT` and `SEND_SCOPES`; keepalive/zoom/font helpers now share one clamp |
| `src/components/Settings.tsx` | new 自动重连 block (off by default, attempts, initial/max delay presets + custom, computed backoff chips); default-port field validates through `normalizePort`; advanced info shows the reconnect range and current policy |
| `src/components/ConnectionDialog.tsx` | port saving uses `normalizePort`; advanced section states auto-reconnect defaults to `none` |
| `src/styles.css` | styles for the backoff preview chips |
| `src/types.ts` | `Connection.jumpHosts` and `Connection.proxyId` |
| `src/data.ts` | demo connections bound to proxies (2 / 1 / 1) and two 1-hop routes |
| `src/components/ConnectionDialog.tsx` | 跳板机 field with 8-hop validation; proxy selector |
| `src/components/Misc.tsx` | proxy usage counted from live connections; delete refused while in use |
| `src/styles.css` | `select` shares the connection-field styling |
| `dist/` | rebuilt with `npm run build` |

Verification: `npm run build` (tsc + Vite) exits 0. The latest build emitted
`dist/index.html`, `dist/assets/index-DIktG94m.css` and
`dist/assets/index-ChvLme2-.js`.

Browser verification on the latest build (`http://127.0.0.1:43167/`), driven
over CDP with `web_walkthrough_record`:

- on load the root carries the saved values — in the test profile
  `style="--term-font: 12px; --term-weight: 600;"` after the weight was changed;
- choosing **600** under 终端字重 rewrites it to `--term-weight: 600`;
- choosing **16px** under 终端字号 rewrites it to `--term-font: 16px`;
- the new 命令发送范围 block renders `selected-ssh` / `current` / `all-ssh`
  with `current` marked as the native default and the 200-id note.

Earlier browser checks of the monitoring and connection-dialog copy:

- the overview starts at `资源监控 每 1s 7/11 项`;
- choosing **10s** changes it to `每 10s 7/11 项`;
- enabling the **GPU** chip changes it to `每 10s 8/11 项`;
- turning monitoring **off** shows `资源监控 已关闭`, and back **on** restores
  `每 10s 8/11 项` (the choices persist in local storage);
- in the connection dialog, an SSH/SFTP connection shows
  `资源监控：默认开启 · 每 1s · 7/11 项`, while Telnet shows
  `资源监控：此连接类型不启用（原生只对 ssh 类型生效）`.

---

## 14. Audit log for the latest decompilation pass

Each row is a function that was opened with `native_function_pseudocode` in this
run, what the pseudo-C/disassembly actually showed, and whether the rebuild
already matched it.

| Function | Re-read evidence | Rebuild |
|---|---|---|
| `KeepalivePolicy::from_profile` `0x19cb650` | `ecx = 0x1e` default interval; `5` lower bound; `0xe10` = 3600 upper; `0x20` = 32 max misses; `eax = 3` misses fallback; `-1` disabled sentinel | unchanged, `resolveKeepalive()` already matched |
| `ReconnectPolicy::from_profile` `0x19c4070` | `r13d = 2` s default initial; `0xfa` = 250 ms floor; `0x493e0` = 300000 ms ceiling; absent max delay floors at `0x1e` = 30 s; `0x19c41d8` clamps a supplied max delay to 300000 and `0x19c41e7` raises it to at least the initial delay | unchanged, `resolveReconnectPolicy()` matched |
| `ReconnectPolicy::delay_for_attempt` `0x19c4260` | `sub esi,1`; `cmp esi,8`; `shl eax,cl`; multiply by `[rdi+8]` (initial delay); compare with `[rdi+0x18]` (max delay) | unchanged, `reconnectDelayMs()` uses `initial × 2^min(attempt−1, 8)` capped by max delay |
| `normalize_ui_preferences` `0x19e3d90` | `+0x75c` compared with `0x190` / `0x1f4` / `0x258`; anything else stored as `0x190`; zoom fallback `0x64`, lower `0x50`, upper `0xc8` | values unchanged; **wiring fixed** — the saved font size/weight were never written to CSS |
| `is_supported_idle_lock_minutes` `0x19ffd30` | 90-entry jump table; for 120–180, `value-120 <= 60` and bit test `0x1000000040000001` (bits 0, 30, 60) | unchanged, the 13-value list is exact |
| `<SshConnectionDefaults as Default>::default` `0x1a1ed70` | 7-metric vector built first, 11-metric vector second; `[rbx+0x60] = 1`; `[rbx+0x68] = 0x10100` | unchanged |
| `monitoring_enabled_for_profile` `0x19ed450` | type must equal `ssh`; `deviceMode` length 14 `network-device` → false; `enableExecChannel` length 0x11 false → false; otherwise `enableResourceMonitoring`, absent → true | unchanged |
| `prune_transfer_history` `0x1a04e00` | prune only when `len >= 0xc9` (201); final cap `0xc8` (200); finished tasks lose manifest/chunk vectors unless `+0x2a0` (resumable) or `+0x2a1` (cleanupPending) | unchanged |
| `retained_task_indexes` `0x1a04ae0` | non-`done`/`failed`/`cancelled` tasks kept; finished kept only while resumable/cleanup-pending; remaining slots filled by timestamp-sorted finished tasks up to `200 − required` | unchanged for this build's `running/paused/done` model |
| `app_set_terminal_command_history` `0x19ede90` | `mov qword ptr [rsp+0x70], 0x1f4` before the filter/take collector; `command-history.json` length `0x14` | unchanged, 500/trim/blank rules already applied |
| `app_get_command_send_preferences` `0x19ed670` | no-file branch writes `current` and `rememberSelections = false`; unknown stored scope also rewritten to `current` | new `SEND_SCOPE_DEFAULT` / `normalizeSendScope()` |
| `app_set_command_send_preferences` `0x19edab0` | length 12 branch compares `selected` + `-ssh`; length 7 branches compare `current` and `all-ssh`; `take(0xc8)` = 200; file length `0x1d` | **corrected** `SEND_SCOPES` and added the 200 limit |

Build changes for this pass:

| File | Change |
|---|---|
| `src/mechanics.ts` | `SEND_SCOPES` corrected to `selected-ssh` / `current` / `all-ssh`; added `SEND_SCOPE_DEFAULT = 'current'`, `SEND_SCOPE_LABELS`, `normalizeSendScope()`, `COMMAND_SEND_SELECTED_LIMIT = 200`, `COMMAND_SEND_PREFERENCES_FILE` |
| `src/App.tsx` | one effect writes the clamped `fontSize` and `fontWeight` to `--term-font` / `--term-weight` on `<html>`; previously the stylesheet never received them |
| `src/components/Settings.tsx` | read-only 命令发送范围 reference using the corrected native strings, default and 200-id cap |


## 15. 网页版本地服务（重建版增强）

原程序是桌面应用，浏览器无法直接打开 SSH。重建版为网页版补了一个本地小程序，规则如下：

- 只监听 `127.0.0.1:17822`，不监听局域网；Host 头只接受 `127.0.0.1` / `localhost` / `::1`。
- 允许的来源：本机任意端口页面、`https://moonriverheart.github.io`，以及 `DEBUGINSSH_ORIGINS` 里追加的来源。
- 界面首次使用显示「下载本地服务（首次安装）」；下载并双击一次后，程序会：
  - 复制到 `%LOCALAPPDATA%\DebugInSSH`（Windows）或 `~/.local/share/debuginssh`（Linux）；
  - 写入当前用户的开机启动项（不请求管理员权限）；
  - 注册 `debuginssh://` 网页唤起（Windows 注册表 HKCU，Linux xdg-mime）；
  - 打开 `http://127.0.0.1:17822/`。
- 之后网页上的「一键启动服务」通过 `debuginssh://start` 唤起它；服务已在运行时网页每 7 秒探测一次并自动连上。
- API 与 `bridge/server.mjs` 一致：`/api/health`、`connect`、`test`、`exec`、`disconnect`、`list`、`local/*`、`mkdir`、`delete`、`upload`、`download`；另外有 `shutdown` 和 `uninstall`。
- 凭据只存在进程内存；`/api/health` 不含任何凭据，响应不可缓存。
- 静态网页被编译进本地服务二进制（`include_dir`），所以下载后不需要 Node、npm 或项目源码。
- 随网页一起下载的 Linux 本地服务包静态链接 OpenSSL 3，只依赖 glibc、libz 和 libgcc；CI 在 Ubuntu 24.04 上构建的发布资产使用系统 OpenSSL 3。两者都不需要用户安装 OpenSSL 开发包。

这一段是重建版为解决「浏览器不能启动本地程序」增加的能力，不属于原程序反编译出的行为。

## 16. 概览区块：顺序与开关（UiPreferences）

原程序的「新建标签」页不是写死的布局，而是由 `UiPreferences` 里的
`overviewSectionOrder` 和四个 `overviewShow*` 布尔值驱动。这一节是本次
反编译新解出的规则；`app/src/mechanics.ts` 中的
`OVERVIEW_SECTIONS` / `DEFAULT_OVERVIEW_SECTION_ORDER` /
`normalizeOverviewSectionOrder()` 就是它的实现。

### 16.1 字段、偏移与原生默认值

`app_get_ui_preferences`（`0x19da500`）在函数末尾把默认值直接写进返回结构：

```
+0x758  u64 0x101019000000064   →  u32 uiZoomPercent = 100
                                   u16 terminalFontWeight = 400
                                   +0x75e = 1, +0x75f = 1
+0x760  u8  1                    →  showMacosMenuBarIcon = true
+0x761  u32 0                    →  terminalZoomLocked / uiZoomLocked /
                                   rememberWindowSize / compactTabBar = false
+0x765  u32 0x01010101           →  filePanelRememberRatio = true
                                   overviewShowStats = true
                                   overviewShowRecent = true
                                   overviewShowAllConnections = true
+0x769  u16 0x0201               →  overviewShowQuickActions = true
```

字段名与偏移由 `UiPreferences` 的序列化器 `0x198a390` 确认：它依次取
`[rbx+0x766]`、`[rbx+0x767]`、`[rbx+0x768]`、`[rbx+0x769]`（指令
`0x198b754` / `0x198b779` / `0x198b79e` / `0x198b7c3`），对应的键分别是
`overviewShowStats` / `overviewShowRecent` / `overviewShowAllConnections` /
`overviewShowQuickActions`（`.rodata` 的 `0x403532` / `0x403543` /
`0x403555` / `0x40356f`）。同一序列化器还确认：

| 偏移 | JSON 键 | 原生默认 | 重建版用途 |
|---|---|---|---|
| `+0x758` | `uiZoomPercent` | `100` | 界面缩放（80–200，见 §6） |
| `+0x75c` | `terminalFontWeight` | `400` | 终端字重，仅 400/500/600（§6） |
| `+0x760` | `showMacosMenuBarIcon` | `true` | macOS 菜单栏图标，网页版不适用 |
| `+0x761` | `terminalZoomLocked` | `false` | 终端缩放锁定，网页版不适用 |
| `+0x762` | `uiZoomLocked` | `false` | 界面缩放锁定，网页版不适用 |
| `+0x763` | `rememberWindowSize` | `false` | 记住窗口大小，网页版不适用 |
| `+0x764` | `compactTabBar` | `false` | 紧凑标签栏；当前使用 `single-row` |
| `+0x5c8` | `tabBarLayout` | `"single-row"` | 标签栏布局，见 §6 |
| `+0x765` | `filePanelRememberRatio` | `true` | 记住文件面板比例 |
| `+0x766` | `overviewShowStats` | `true` | 概览：统计条 |
| `+0x767` | `overviewShowRecent` | `true` | 概览：最近连接 |
| `+0x768` | `overviewShowAllConnections` | `true` | 概览：全部连接 |
| `+0x769` | `overviewShowQuickActions` | `true` | 概览：快速操作 |
| `+0x720` | `overviewSectionOrder` | `["stats","recent","allConnections","quickActions"]` | 概览区块顺序 |

### 16.2 默认顺序：四个字符串从哪来

`default_overview_section_order`（`0x19ed430`）只是把 `0x34ed950` 处的
`&[&str]` 交给 `Vec<String>` 的收集器。该数组是 4 个 `(&str, len)`：

| 指针 | 长度 | 字符串 |
|---|---|---|
| `0x13fc5ea` | 5 | `stats` |
| `0x13fc5ef` | 6 | `recent` |
| `0x13fc5f5` | 14 | `allConnections` |
| `0x13fc603` | 12 | `quickActions` |

指针取自 `.data.rel.ro` 的 `R_X86_64_RELATIVE` 重定位（`0x34ed950` /
`0x34ed960` / `0x34ed970` / `0x34ed980`）；四个字符串在
`0x13fc5ea` 起连续存放，字节为 `statsrecentallConnectionsquickActions`。
注意是 **camelCase** 的 `allConnections` / `quickActions`，不是连字符形式。

### 16.3 归一化规则（`normalize_ui_preferences`，`0x19e3d90`）

读取已保存的顺序后，函数在 `0x19e4e60`–`0x19e53a0` 之间重建向量：

1. 只接受四个 id：先按长度 5 / 6 / 14 / 12 走 `0x3fa8a8` 的跳转表，
   再逐字节比较 `stats`、`recent`、`allConnections`、`quickActions`。
2. 未知值直接丢弃。
3. 重复值也丢弃：每加入一项之前，用 `bcmp` 扫描已保留的向量。
4. 四个 id 中缺少的，按原生默认顺序 `stats → recent → allConnections →
   quickActions` 追加（`0x19e512f` 追加 `stats`，随后依次追加其余三项）。
5. 结果恒为 4 项且互不重复；顺序是「用户保存的合法相对顺序 + 缺失项补在末尾」。

等价的 TypeScript：

```ts
const out: OverviewSection[] = []
for (const id of saved) {
  if (VALID.includes(id) && !out.includes(id)) out.push(id)
}
for (const id of DEFAULT_ORDER) {
  if (!out.includes(id)) out.push(id)
}
```

四个可见性布尔值彼此独立：即使某个区块被隐藏，它仍保留在顺序数组里；
重新打开开关时回到原来的位置。

### 16.4 重建版怎么用

| 位置 | 行为 |
|---|---|
| `src/mechanics.ts` | `OVERVIEW_SECTIONS` = 四个原生 id；`DEFAULT_OVERVIEW_SECTION_ORDER`；`normalizeOverviewSectionOrder()` 实现上面的过滤/去重/补齐；`defaultOverviewPreferences()` 四个开关全开；`normalizeOverviewPreferences()` 读取旧存档并修正；`moveOverviewSection()` / `toggleOverviewSection()` |
| `src/App.tsx` | `overview` 设置在 `localStorage` 的 `debuginssh.v3.overviewPreferences`，读写都经过归一化；并已加入首页渲染的依赖，改开关立即生效 |
| `src/components/Home.tsx` | 欢迎标题和四个主按钮保持固定（原程序也是标题 + 主按钮在上），下面按 `overview.order` 渲染：`stats` 统计条 + 资源监控摘要、`recent` 最近连接、`allConnections` 全部连接（没有连接时不显示空区块）、`quickActions` 快速操作（本地终端 / 命令管理器 / 连接管理器 / 查看文档四个入口，对应原程序截图中的「快速操作」） |
| `src/components/Settings.tsx` | 新增「概览」设置组：四行开关 + 上移/下移按钮；说明文字直接写出原生 id 与补齐规则 |
| `src/styles.css` | 区块间距、全部连接的 chip、2×2 快速操作网格、窄屏单列 |

原程序的「快速操作」区块（`quickActions`）和欢迎区的主按钮是两回事：
`checks/win5-new.png` 里上方是「新建连接 / 连接管理器 / 本地终端」，
下方单独有「快速操作」四宫格。重建版按这个结构放置，因此
`quickActions` 不是主按钮组，而是页面底部的快速操作卡片。

### 16.5 验证

- `npm run build` 通过（tsc + Vite）；产物为
  `dist/assets/index-BWivwnmX.css` 与 `dist/assets/index-D7VbZ6yf.js`。
- 在 1440×1000 的浏览器中：默认顺序为统计条 → 最近连接 → 全部连接 →
  快速操作；隐藏「快速操作」后该区块消失；把「快速操作」上移后顺序变为
  统计条 → 最近连接 → 快速操作 → 全部连接。
- 故意写入非法存档 `order: ["recent","bogus","recent"]` 后刷新，读回
  `["recent","stats","allConnections","quickActions"]`，且
  `visible.stats=false` 仍然生效（统计条不渲染）。
- 390 px 宽度下快速操作变为单列、全部连接 chip 占满一行，页面可纵向滚动，
  没有横向溢出；浅色和深色主题都使用现有 CSS 变量，截图见
  `checks/overview-*.png`。

---

## 17. 文件传输：重试与同名处理（0x1cef170）

这一节来自对 `run_directory_transfer` 闭包（`0x1cef170`，1964 条指令）的
重读。重试策略不是独立函数，而是内联在这个状态机里的循环；`sleep_transient_backoff`
（`0x1cf2650`）只是一个 future，真正的次数和延时由下面的指令决定。

### 17.1 最多重试 2 次

`TransferTask` 在闭包内的 `retryAttempt` 字段是 `+0x1fc`（u32，从 0 开始）：

```asm
0x1cf0c32  mov  eax, [rbx+0x1fc]
0x1cf0c38  inc  eax
0x1cf0c3a  mov  [rbx+0x1fc], eax     ; 每次失败后 retryAttempt++
...
0x1cf10df  cmp  dword ptr [rbx+0x1fc], 2
0x1cf10e6  ja   0x1cf1c6c            ; retryAttempt > 2 → 不再重试
```

判定在自增之后：第 1、2 次失败后各重试一次，第 3 次失败（attempt = 3）
直接走永久失败分支。所以**总尝试次数最多 3 次，重试最多 2 次**。

### 17.2 退避公式：1 秒、4 秒

重试前在同一闭包里计算等待时长（`std::time::Duration` 是 `{ u64 secs, u32 nanos }`）：

```asm
0x1cf17d0  mov  eax, [rbx+0x1fc]     ; retryAttempt（1 或 2）
0x1cf17d8  sub  eax, 1
0x1cf17db  cmovb eax, ecx            ; 下溢按 0 处理
0x1cf17de  lea  ecx, [rax+rax]       ; ecx = 2 × exponent
0x1cf17e1  mov  edx, 1
0x1cf17e6  shl  edx, cl              ; edx = 1 << (2 × (retryAttempt−1))
0x1cf17e8  cmp  ecx, 0x20
0x1cf17eb  mov  ecx, 0xffffffff
0x1cf17f0  cmovae rdx, rcx           ; 移位量 ≥ 32 时饱和
0x1cf17f6  cmovs rdx, rcx            ; 负值也饱和
0x1cf1801  mov  [rbx+0x208], rdx     ; Duration.secs
0x1cf1808  mov  dword ptr [rbx+0x210], 0   ; Duration.nanos = 0
```

数学形式：

```
delay_seconds(attempt) = 2^min(2 × max(attempt − 1, 0), 31)
```

于是 **第 1 次重试等 1 秒，第 2 次重试等 4 秒**；没有第三个指数，因为
attempt 到 3 就被 17.1 拦下了。

### 17.3 瞬时错误 vs 永久错误

同一闭包在两条日志里区分两类失败：

| 地址 | 字符串 | 行为 |
|---|---|---|
| `0x3cc2aa`（引用 `0x1cf118d`） | `retrying file after transient error: ` | 进入重试循环 |
| `0x3caa7c`（引用 `0x1cf0eb7`） | `file skipped after permanent error: ` | 不重试，直接跳过该文件 |

分类函数是内联的，字符串表里没有可引用的错误码清单，因此重建版用
`isTransientTransferError()` 识别桥接层会返回的传输类错误（超时、连接重置、
broken pipe、网络中断等），其余按永久错误处理。这个分类是重建版对原生
内联逻辑的近似，**次数与延时是原生精确值**。

### 17.4 同名文件：缺省是“跳过”

`transfer_conflict_policy`（`0x19e7090`）从任务 JSON 里按 14 字节的
`conflictPolicy` 取值；字段不存在时：

```asm
0x19e70de  mov  byte ptr [rbx+8], 2   ; 缺省策略 = 变体 2
0x19e70e2  mov  qword ptr [rbx], -1   ; Ok(...)
```

`prepare_conflict_task`（`0x1a048a0`）开头对变体 2 直接返回
`None`（`Option` 的 niche 值 `-1`，即不创建冲突任务）：

```asm
0x1a048ae  cmp  dl, 2
0x1a048b1  je   0x1a04a46
...
0x1a04a46  mov  qword ptr [rdi], -1   ; Option::None
```

因此原程序在未指定 `conflictPolicy` 时的行为是**同名跳过**，与重建版
默认的 `skip` 一致。重建版的下拉值也从 `overwrite` 改为原生字符串
`replace`，语义不变（`skip` / `replace` / `rename`）。

### 17.5 重建版怎么用

| 位置 | 改动 |
|---|---|
| `src/mechanics.ts` | 新增 `TRANSFER_RETRY_LIMIT = 2`、`TRANSFER_RETRY_BASE_DELAY_MS = 1000`、`transferRetryDelayMs()`（`2^(2×(attempt−1))` 秒）、`isTransientTransferError()` |
| `src/types.ts` | `TransferTask` 增加 `retryAttempt?`、`error?`，状态增加 `failed` |
| `src/components/Transfer.tsx` | 上传/下载失败时，若是瞬时错误且 `retryAttempt < 2`，显示“第 n/2 次重试 · Xs 后”并等待 1 s / 4 s；第 3 次失败标记 `failed` 并保留错误文本；任务卡显示重试次数 |
| `src/components/Transfer.tsx` | 同名下拉的内部值 `overwrite` 改为原生的 `replace` |

### 17.6 验证

- `npm run build`（tsc + Vite）通过。
- `transferRetryDelayMs(1) = 1000`、`transferRetryDelayMs(2) = 4000`，
  与 17.2 的公式一致。
- 任务卡在失败时显示“失败 · 重试 n/2”，悬停可看到最后一次错误；
  瞬时错误最多重试 2 次，永久错误立即失败。

### 17.7 仍然没有恢复的

原生重试循环只出现在目录传输闭包里；单文件上传/下载没有单独的
重试函数。重建版把同一条规则用于单个任务，这是为了在网页桥接层
（一次 `upload`/`download` 调用对应一个任务）上保持同样的可观察行为，
属于重建版的应用方式，不是原程序对单文件另有常数。

## 18. 本次反编译：UiPreferences 尾部字节图与保活零间隔

本节记录最新一次 Deep/内置反编译的结果。所有函数都先用
`native_functions_search` 按名字定位，再用 `native_function_pseudocode`
读取；关键常数用 `native_function_disassemble` 逐条核对。

### 18.1 本次读取的函数

| 地址 | 符号 | 用途 |
|---|---|---|
| `0x19da500` | `fileterm_lib::commands::app_get_ui_preferences` | 写出一份完整默认值（0x770 字节） |
| `0x198a390` | `<UiPreferences as Serialize>::serialize` | 按字段顺序写出 JSON 键；键→偏移的来源 |
| `0x198ee10` | `UiPreferences::deserialize::__FieldVisitor::visit_str` | 反序列化键表；`fileListFontSize` 的键在 `0x3f6da0` |
| `0x19e3d90` | `normalize_ui_preferences` | 版本迁移、字重、缩放、主题/标签栏归一化 |
| `0x19db300` | `app_set_ui_preferences` | 合并输入、归一化、写盘并广播 |
| `0x19cb650` | `<KeepalivePolicy>::from_profile` | 保活键、默认值、5–3600 s / 1–32 次、零间隔 |
| `0x19c4260` | `<ReconnectPolicy>::delay_for_attempt` | 退避公式、指数上限 8、溢出饱和 |
| `0x20b4320` | `LogLevel::parse` | 五个级别、trim + 小写、精确匹配 |
| `0x19ed940` | `app_get_terminal_command_history` | 历史文件必须是 JSON 数组 |
| `0x19ede90` | `app_set_terminal_command_history` | `take(0x1f4)` = 500、空白过滤 |
| `0x1a04e00` | `prune_transfer_history` | 201 条触发、保留后回落 |

### 18.2 UiPreferences 尾部字节图（`0x19da500` 的写入）

`app_get_ui_preferences` 在返回前把默认值直接写进结构体。最后几次写入是：

```asm
mov  dword ptr [r12+0x738], 0
mov  rax, 0x101019000000064     ; 64 00 00 00 90 01 01 01
mov  qword ptr [r12+0x758], rax
mov  byte  ptr [r12+0x760], 1
mov  dword ptr [r12+0x761], 0
mov  dword ptr [r12+0x765], 0x1010101
mov  word  ptr [r12+0x769], 0x201
```

按小端展开，并与序列化器 `0x198a390` 的键顺序对照，得到：

| 偏移 | 宽度 | 字段 | 默认值 | 证据 |
|---|---|---|---|---|
| `+0x720` | 24 | `overviewSectionOrder`（Vec） | `stats/recent/allConnections/quickActions` | `default_overview_section_order 0x19ed430`；§16 |
| `+0x738` | u32 | `fileListFontSize`（输入键 `0x3f6da0`） | `0` | `app_get 0x19da500` 写 0；`normalize 0x19e3d90` 再次写 0 |
| `+0x740` | 24 | `diagnosticLogCategories`（BTreeMap） | `default_categories` | 序列化器 `0x198a390` |
| `+0x758` | u32 | `uiZoomPercent` | `100` | `0x19da500`；`0x19e3d90` 夹到 80–200 |
| `+0x75c` | u16 | `terminalFontWeight` | `0x190` = 400 | `0x19da500`；`0x19e3d90` 只收 400/500/600 |
| `+0x75e` | u8 | `basicLoggingEnabled` | `1`（开） | `0x19da500` 的 64 位常量末字节 |
| `+0x75f` | u8 | `autoCheckUpdates` | `1`（开） | 同上 |
| `+0x760` | u8 | `showMacosMenuBarIcon` | `1`（开） | `mov byte [r12+0x760],1` |
| `+0x761` | u8 | `terminalZoomLocked` | `0` | `mov dword [r12+0x761],0` |
| `+0x762` | u8 | `uiZoomLocked` | `0` | 同上 |
| `+0x763` | u8 | `rememberWindowSize` | `0` | 同上 |
| `+0x764` | u8 | `compactTabBar` | `0` | 同上 |
| `+0x765` | u8 | `filePanelRememberRatio` | `1` | `mov dword [r12+0x765],0x1010101` |
| `+0x766` | u8 | `overviewShowStats` | `1` | 同上 |
| `+0x767` | u8 | `overviewShowRecent` | `1` | 同上 |
| `+0x768` | u8 | `overviewShowAllConnections` | `1` | 同上 |
| `+0x769` | u8 | `overviewShowQuickActions` | `1` | `mov word [r12+0x769],0x201` |
| `+0x76a` | u8 | `diagnosticLogDefaultsVersion` | `2` | 同一个 16 位写入的高字节 |

`fileListFontSize` 只出现在反序列化键表 `0x198ee10`（键地址 `0x3f6da0`），
没有被序列化器 `0x198a390` 写出；`normalize_ui_preferences` 在
`normalize` 开头把 `+0x738` 重写为 0（即“自动”）。这是输入兼容字段，
不是可以持久化的可调项，所以重建版不把它做成设置项。

### 18.3 `diagnosticLogDefaultsVersion`：0/1 迁移到 2

`normalize_ui_preferences` 的第一段就是版本迁移：

```
cmp  byte [rsi+0x76a], 1
ja   keep
...  mov byte [rsi+0x76a], 2
keep:
```

即保存值 `0` 或 `1` 一律改成 `2`，`2` 及以上保持不变；默认值也是 `2`
（§18.2）。重建版新增 `DIAGNOSTIC_LOG_DEFAULTS_VERSION = 2` 和
`normalizeDiagnosticLogDefaultsVersion()`，并在“设置 → 诊断与更新”显示
当前日志格式版本。原生用 `>` 而不是 `>=`，所以 `2` 不会被改写。

### 18.4 保活：间隔 0 等于关闭（本次修正）

`KeepalivePolicy::from_profile`（`0x19cb650`）的反汇编在夹取之前先做
零值判断：

```asm
0x19cb6b2  48 85 c9        test rcx, rcx        ; rcx = 间隔
0x19cb6b5  0f 94 c0        sete al
0x19cb6b8  40 80 f5 01     xor  bpl, 1          ; bpl = !enabled
0x19cb6bc  40 08 c5        or   bpl, al         ; 关闭 或 间隔为 0
0x19cb6bf  75 21           jne  0x19cb6e2        ; -> mov ebp,-1（哨兵）
0x19cb6c1  48 83 f9 06     cmp  rcx, 6
0x19cb6c5  b8 05 00 00 00  mov  eax, 5
0x19cb6ca  48 0f 43 c1     cmovae rax, rcx      ; max(5, value)
0x19cb6ce  48 3d 10 0e 00 00 cmp rax, 0xe10
0x19cb6d4  41 bf 10 0e 00 00 mov r15d, 0xe10
0x19cb6da  4c 0f 42 f8     cmovb r15, rax       ; min(3600, ...)
```

所以：`enabled = false` **或** 间隔为 `0` 时，策略字段写入 `-1` 哨兵；
只有间隔非零才夹到 5–3600 秒。重建版原先只夹间隔（0 会变成 5 并继续
保活），本次改为 `active = enabled && rawInterval > 0`，两种关闭路径都
返回 `timeoutSentinel = -1`。缺失间隔仍默认 30 秒；`keepaliveMaxMisses`
缺失或为 0 回落到 3，否则取 `min(32, value)`（`0x19cb70f`–`0x19cb723`）。

### 18.5 退避：指数上限 8，溢出饱和到最大延迟

`delay_for_attempt` 的反汇编逐条确认公式：

```asm
0x19c4262  sub  esi, 1          ; attempt - 1
0x19c4265  cmovb esi, eax       ; attempt 0 -> 0（eax 已清零）
0x19c4268  cmp  esi, 8
0x19c426b  mov  ecx, 8
0x19c4270  cmovb ecx, esi       ; exponent = min(attempt-1, 8)
0x19c4273  mov  eax, 1
0x19c4278  shl  eax, cl         ; 2^exponent
0x19c427a  mul  qword [rdi+8]   ; × initialDelay
0x19c427e  jo   0x19c42e5       ; 溢出 -> r8d = -1
...
0x19c42b3  cmp  r8d, -1
0x19c42b7  cmove r8d, ecx       ; 溢出时取 maxDelay
0x19c42bb  cmove rsi, rax
0x19c42d6  cmovne r8d, ecx      ; 否则取 min(计算值, maxDelay)
```

公式仍是 `min(maxDelay, initialDelay × 2^min(attempt−1, 8))`，但溢出不
是无上限，而是直接落到 `maxDelay`。JS 的 `Number` 在 2^8 × 300000 内
不会溢出，重建版无需额外分支，`reconnectDelayMs` 与之一致。

### 18.6 日志级别：先 trim，再按 ASCII 小写精确匹配

`LogLevel::parse`（`0x20b4320`）先调用
`str::trim_matches(char::is_whitespace)`，再用 SIMD/逐字节比较把 ASCII
`A`–`Z` 转小写，最后只比较五个完整字符串：`trace`、`debug`、`info`、
`warn`、`error`（`0x20b4320` 内分别对应长度 5/5/4/4/5）。不接受前缀
（例如 `WARNING`）或空串。重建版 `normalizeLogLevel` 已做
`trim().toUpperCase()` 后精确匹配，与原生一致。

### 18.7 命令历史文件：读必须是数组，写固定 500

- `app_get_terminal_command_history`（`0x19ed940`）把文件内容解析为
  `serde_json::Value`，只接受数组（tag `4`）；否则返回空列表，然后逐项
  `filter_map` 成 `{ command, createdAt }`。
- `app_set_terminal_command_history`（`0x19ede90`）把输入交给
  `take(0x1f4)` 的收集器：`str::trim_matches` 后丢弃空白，最多保留
  **500** 条；条目步长 `0x20`（32 字节），文件名
  `command-history.json`（20 字节，`0x14`）。
- 原生 setter 本身不按命令去重；“同一命令只留最新”是前端在写入前做的
  （§1），重建版保留了这两层。

### 18.8 传输日志：201 触发，保留后收缩

`prune_transfer_history`（`0x1a04e00`）开头：

```asm
0x1a04e11  48 8b 57 10                 mov rdx, [rdi+0x10]   ; len
0x1a04e15  48 81 fa c9 00 00 00        cmp rdx, 0xc9
0x1a04e1c  0f 82 05 01 00 00           jb  0x1a04f27        ; < 201 -> skip
```

只有长度 ≥ 201 才调用 `retained_task_indexes`（`0x1a04ae0`）并
`retain`；`retain` 之后在 `0x1a050f3`–`0x1a05109` 用
`max(len, 200) × 2` 与容量比较，容量过大才收缩。未完成/可恢复任务始终
保留，已完成任务按 `updatedAt/createdAt` 从新到旧补满 200 条，再释放
详情/manifest 负载（§5）。重建版 `retainTransferHistory` /
`TRANSFER_HISTORY_PRUNE_AT = 201` / `TRANSFER_HISTORY_LIMIT = 200`
与之一致。

### 18.9 本次对构建的改动

| 文件 | 改动 |
|---|---|
| `src/mechanics.ts` | `resolveKeepalive` 增加“间隔 ≤ 0 即关闭”，返回 `timeoutSentinel = -1`；新增 `BASIC_LOGGING_ENABLED_DEFAULT`、`AUTO_CHECK_UPDATES_DEFAULT`、`SHOW_MACOS_MENU_BAR_ICON_DEFAULT`、`DIAGNOSTIC_LOG_DEFAULTS_VERSION = 2`、`normalizeDiagnosticLogDefaultsVersion()` |
| `src/components/Settings.tsx` | 新增“诊断与更新”分组：自动检查更新（默认开）、基础诊断日志（默认开）、诊断日志格式版本（默认 2），两个开关写入浏览器存储；版本读取经过 `normalizeDiagnosticLogDefaultsVersion()`；保活开关初始化时读取已存间隔，间隔为 0 显示为关闭（与原生 `-1` 哨兵一致） |
| `MECHANICS.md` | 本节；顶部新增本次 pass 的摘要 |

验证：`npm run build`（`tsc -b && vite build`）通过，产物
`dist/assets/index-DHxlWKaK.js`；`resolveKeepalive(true, 0, 3)` 现在返回
`enabled: false, timeoutSentinel: -1`，`resolveKeepalive(true, 30, 3)`
仍返回 `enabled: true, intervalSeconds: 30, maxMisses: 3,
timeoutSentinel: 0`。

### 18.10 仍然没有恢复的

- `diagnosticLogCategories` 的默认类别名在 `default_categories` 里由
  一个静态数组构造，函数地址已定位但类别字符串是打包的 blob，未逐项
  解码；重建版不展示这一映射。
- `fileListFontSize` 的具体取值范围没有独立的归一化分支（归一化直接
  写回 0），因此只记录“默认 0 / 输入兼容字段”，不做可调项。
- 原生 DPI 缩放与窗口尺寸（`rememberWindowSize` 等）在网页端没有等价
  物；重建版只保留字段默认值，不模拟窗口行为。



## 19. v1.0.1 issue fixes (2026-11-30)

Nine reports were reproduced from the code paths that caused them, fixed, and
re-tested end to end against a real local sshd and a scripted Telnet server.

### 19.1 zsh / oh-my-pwsh prompt corruption (#1)

**Cause.** A PTY paints a screen: zsh (oh-my-zsh) redraws its prompt with
`\r`, `ESC[K`, backspaces and colour/title escapes. The terminal split chunks on
`\n` and deleted `\r`, so every redraw was concatenated. The zsh partial-line
marker (`%` plus spaces) became visible and typed characters appeared several
times.

**Fix.** `src/term.ts` renders a chunk by replaying the screen edits: carriage
return moves to column 0, backspace moves left, `ESC[K/J/C/D/G/H/P/@/X` edit the
line buffer, SGR/OSC/DCS/title/charset sequences are dropped, incomplete escapes
are held as `pending`, and CJK width/tabs stay aligned. Both SSH PTY lines and
the live tail go through it. The bridge no longer cuts the live tail at the last
`\r`.

**Evidence.** `test/term.test.ts` includes a real oh-my-zsh redraw fixture and a
browser run where the log shows `➜  ~` with no `%` or repeated text.

### 19.2 Windows extended-length paths (#2)

**Cause.** `fs::canonicalize` returns `\\?\C:\…` (or `\\?\UNC\server\share`),
which is correct for the OS but unreadable in a breadcrumb; the UI showed it
verbatim.

**Fix.** Rust `display_local_path` strips the prefix before returning
`DirListing.path`, `FileItem.path` and `local_home`; the React file panes also
normalise every displayed path through `prettyPath`. File operations still use
the original path.

### 19.3 Windows local terminal defaulted to cmd / PowerShell errored (#3)

**Cause.** The local terminal ran one command at a time through `cmd /C` (Rust)
or `exec` (Node). Typing `powershell` started a redirected PowerShell with no
console, so PSReadLine failed with “console output doesn't support virtual
terminal processing”. A pipe also has no prompt, no interactive input and no
job control.

**Fix.** The local terminal now keeps one shell process per tab:

- Rust (`local-service` and Tauri) opens a real PTY with `portable-pty`
  (ConPTY on Windows, `openpty` on Unix), preferring `pwsh.exe`, then
  `powershell.exe`, then `cmd.exe`; the user profile works.
- The Node companion starts PowerShell (no profile) or `$SHELL`, and converts
  the composer's bare `\r` to a newline for the pipe.
- New endpoints `local/shell/open|read|write|resize|close` are implemented in
  both backends and exposed through `api.ts`.

### 19.4 Telnet was still handled as SSH (#4)

**Cause.** Selecting the Telnet type only changed the badge/port. “Connect”
always called the SSH login, so every Telnet host failed.

**Fix.** Telnet now has its own transport in the Node and Rust backends:

- TCP connect, `IAC WILL TTYPE/NAWS/SGA` and `DO SGA`, `DO TTYPE`/`DO NAWS`
  answered, NAWS sent on connect and resize.
- Incoming `IAC` commands and subnegotiations are stripped (with a partial-command
  buffer across chunks), so `ÿû…` never reaches the log.
- CRLF is applied on write; the same line buffer/read protocol as SSH is reused.
- The frontend skips the SSH credential dialog for Telnet and answers the login
  prompt in the terminal.

### 19.5 A dead session stayed green (#5)

**Cause.** The tab's status was only set when the initial connect failed. A
later TCP drop closed the SSH client but nothing told the renderer.

**Fix.** The session view polls every 5 s (`session/state`, `telnet/state`) and
marks the tab/connection offline after two consecutive misses; a reconnect bar
appears. The Node backend reports `connected:false` when the socket is gone; the
Rust probe opens and closes a channel with a 2 s timeout (a keepalive write alone
can sit in the socket buffer after the peer disappeared). `keepalive` remains
enabled in both.

### 19.6 Double-click did not reconnect a closed tab (#6)

**Fix.** `TabBar` calls `reconnectTab` on double-click of a `closed` terminal
tab. It reuses the tab's stored credentials, replaces the tab id with a fresh
session id (so the old terminal unmounts and releases its dead session before
the new login), and remounts the view. The reconnect bar uses the same path.
The first version of this fix passed the prop only to the terminal view, not to
`TabBar`; the browser check caught it before release.

### 19.7 Optional saved password (#7)

**Fix.** `src/secrets.ts` stores an opt-in password as AES-GCM ciphertext with a
random per-install key in local storage. The credential dialog has a
“记住密码，下次直接连接” checkbox and a clear risk note; `requestAuth` uses a
saved password automatically; a rejected saved password is forgotten and the
dialog is shown again; Settings → 安全 shows the count and clears all. This
mirrors the original's `profile-secrets.json` option without pretending the
browser is an OS keychain.

### 19.8 ↑/↓ only worked in an empty box (#8)

**Fix.** The composer keeps a history cursor and the half-typed draft. ↑ walks
older commands even when text is present, ↓ walks back and finally restores the
draft; typing resets the cursor. When the suggestion list is open, ↑/↓ still
choose a suggestion (which is itself history/template selection).

### 19.9 SFTP “Unable to startup channel” after idle (#9)

**Cause.** The SFTP channel (or the whole TCP connection) can be closed by the
server/firewall while the user is away. Node cached the dead `Sftp` object; Rust
called `session.sftp()` on a dead session. The next list/upload/download then
failed with `[Session(-21)] Unable to startup channel`.

**Fix.** Node clears the cached channel on `close`/`error`; a `withSftp` wrapper
invalidates it, rebuilds the SSH session from the remembered input and retries
once. Rust `sftp_for` does the same with the saved `ConnectInput`. The status
probe keeps dead sessions detectable. Verified by cutting an in-process TCP
proxy and doing a list again: both backends reconnect and return entries.

### 19.10 Tests added

- `test/term.test.ts` (9): ANSI/OSC/CSI, CR redraw, backspace, pending escapes,
  CJK width, Windows path form, real zsh fixture.
- `test/secrets.test.ts` (4): AES round trip, no plaintext, per-connection
  forget, clear, damaged record.
- `test/integration.mjs` (10): SSH connect/PTY/exec, SFTP list/upload/download/
  delete, local shell, Telnet negotiation/login, disconnect state, SFTP recovery
  after a cut TCP proxy.
- `test/browser-check.mjs` (8) and `test/browser-telnet.mjs` (5): real browser
  runs for prompt formatting, command execution, ↑ history, status dot,
  reconnect bar, double-click reconnect, Telnet login and no IAC leak.

---

## 20. 命令模板与命令文件夹（`0x19e29b0` / `0x2170c20` / `0x216b7c0`）

这一节是本次反编译新增的：重建版的「命令管理器」原来把分类当成模板上的一个
自由文本字段，也没有参数。原版其实有两份独立存储、一套 `[p#N]` 占位符语法，
以及“删除分类时子项上移”的规则。

### 20.1 本次读取的函数

| 地址 | 符号 | 读出了什么 |
|---|---|---|
| `0x19e29b0` | `fileterm_lib::commands::render_command_template` | 占位符正则、1 基下标、越界保留原样 |
| `0x2170c20` | `fileterm_lib::services::profile_ops::create_command_template` | 模板字段、类型、id 前缀、`order`、`appendCarriageReturn` 默认值 |
| `0x2171f80` | `profile_ops::delete_command_template` | 按 id 从 `commands.json` 删除并保存 |
| `0x216b7c0` | `profile_ops::create_command_folder` | 文件夹字段、类型、id 前缀、根 `parentId`、`order` |
| `0x216d7b0` | `profile_ops::update_command_folder` | 读取旧记录、替换补丁字段、两份存储一起保存 |
| `0x216c9f0` | `profile_ops::delete_command_folder` | 子命令/子文件夹的 `parentId` 改成被删文件夹的父级 |
| `0x216e2e0` | `profile_ops::heal_command_templates` | 缺 `command` 补空串、缺 `appendCarriageReturn` 补 true |
| `0x2311ea0` | `commands::app_execute_command_template` 闭包 | 读取 `appendCarriageReturn`、渲染并发送终端输入 |

### 20.2 占位符语法：`[p#N]`

`.rodata` 的 `0x13fc176` 处有 11 个字节，就是原版编译好的正则：

```
5c 5b 70 23 28 5c 64 2b 29 5c 5d     \[p#(\d+)\]
```

`render_command_template`（`0x19e29b0`）在启动时编译这个正则；`0x13fc181`
的 39 字节 panic 文本是 `"constant placeholder regex must compile"`，说明它
是常量正则而不是运行时拼接的。

替换规则（从 `0x19e2d77`…`0x19e302e` 的匹配循环读出）：

| 情况 | 结果 |
|---|---|
| `[p#N]`，`1 ≤ N ≤ params.len()` | 替换为 `params[N−1]`（**1 基**） |
| `N = 0` | 原样保留（`dec rax` 后为 0，直接走 leave 路径） |
| `N > params.len()` | 原样保留 |
| 数字溢出 / 不是数字 | 不匹配，原样保留 |
| 参数值是空串 | 替换成空串（参数是普通字符串） |
| 两个占位符之间的文本 | 原样复制 |

因此“参数个数”就是模板里出现过的最大 `N`；重建版用
`commandTemplateParameterCount()` 求这个值，再弹窗要求填 N 个值。

### 20.3 存储文件与记录字段

两份文件的名字在 `0x1423fa0` / `0x1423fb4`：

| 文件 | 地址 | 长度 |
|---|---|---|
| `command-folders.json` | `0x1423fa0` | 20 |
| `commands.json` | `0x1423fb4` | 13 |

`create_command_template`（`0x2170c20`）写入的字段：

| 字段 | 默认值 / 来源 | 证据 |
|---|---|---|
| `id` | 前缀 `cmd`（`0x1423fdf`，3 字节）+ 生成的后缀 | `0x2170d83` 先建 `"id"`，再 `format!` |
| `type` | `"command-template"`（`0x3f2210`，16 字节） | `movups xmm0,[0x3f2210]` |
| `order` | `SystemTime::now()` 的 Unix 毫秒 | `0x217132b`：`secs×1000 + nanos/1e6`（魔数 `0x431bde83 >> 0x32` 即除 1e6） |
| `command` | 缺省空串 `""` | `0x21716ab` 建 7 字节 `"command"`，插入空 String |
| `appendCarriageReturn` | 缺省 `true` | `0x2171ac0` 写入 `0x101`（serde Bool 标签 1 + 值 1） |
| `name` | 缺省空串 `""` | `0x21717c0` 建 7 字节 `"name"`，插入空 String |

文件夹记录由 `create_command_folder`（`0x216b7c0`）写入：

| 字段 | 默认值 / 来源 | 证据 |
|---|---|---|
| `id` | 前缀 `cmd-folder`（`0x1423fc1`，10 字节）+ 后缀 | `0x216b7c0` 的 `format!` |
| `type` | `"command-folder"`（14 字节） | `0x216bb5a` 用两个立即数拼出 `command-` + `folder` |
| `parentId` | 缺省 `""`（根） | `0x216bd4b` 插入空 String |
| `order` | Unix 毫秒，算法同上 | `0x216c599` 的 `order` 插入 |
| `name` | 调用方传入 | `0x216be5e` 建 4 字节 `"name"` |

`heal_command_templates`（`0x216e2e0`）调用
`heal_typed_entities(..., "command-template", 16)`，然后给每条记录补两个键：

* 缺 `command`（7 字节）→ 插入空字符串；
* 缺 `appendCarriageReturn`（20 字节）→ 插入 `true`。

原版新建模板时**不写** `parentId`；没有这个键的记录不属于任何文件夹（根级）。
`delete_command_folder` 只按 `parentId` 字符串相等来找子项，所以缺键自然不会被
误认成某个文件夹的子项。

### 20.4 删除文件夹：子项上移一级

`delete_command_folder`（`0x216c9f0`）先读两份存储，再遍历所有对象：

```
parentId == 被删文件夹 id  →  parentId = 被删文件夹自己的 parentId
```

也就是命令和子文件夹都移动到上一级；随后从 `command-folders.json` 删除该文件夹。
如果被删的是根文件夹（`parentId == ""`），子项就变成根级。重建版的
`removeCommandFolder()` 与 App 的删除处理照这个规则实现，删除确认框会写明
“命令会移动到上一级，不会被删除”。

`update_command_folder`（`0x216d7b0`）先按 id 找到旧对象，只替换补丁里出现的
字段（`name`、`parentId` 等），未出现的字段保留，然后两份存储一起保存。

### 20.5 重建版怎么用

`src/mechanics.ts`：

* `COMMAND_TEMPLATE_FILE` / `COMMAND_FOLDER_FILE`、两个 `*_TYPE`、两个 id 前缀；
* `COMMAND_TEMPLATE_APPEND_CR_DEFAULT = true`；
* `COMMAND_PLACEHOLDER_REGEX_SOURCE = '\\[p#(\\d+)\\]'`；
* `commandTemplateParameterCount()`、`renderCommandTemplate()`；
* `commandEntityOrder()`（`Date.now()` 取整）与 `removeCommandFolder()`。

`src/components/Commands.tsx`：

* 分类 chip 现在来自 `CommandFolder[]`（`command-folders.json` 模型），不再从
  模板的自由文本里猜；
* 「新建分类」/「删除分类」会写入/删除文件夹记录；删除时按 `0x216c9f0` 把
  该分类里的命令 `parentId` 改成它的父级；
* 模板编辑器的分类下拉框存 `parentId`，保存时保留 `order`，新模板用当前
  毫秒；分类下拉项包含“未分类”（`parentId = ""`）；
* 带 `[p#N]` 的命令发送前弹出参数对话框：按最大 N 生成输入框，实时预览
  `renderCommandTemplate()` 的结果，越界/无效占位符原样保留；
* 卡片显示“需要 N 个参数”，发送后 `uses` 加一。

**没有接上的部分（明确说明）**：`appendCarriageReturn` 已按原版默认值 `true`
存储并在编辑器里可改，但网页版的“发送”只把渲染后的命令填进终端输入框，不会
自动发送回车。原版 `app_execute_command_template`（`0x2311ea0`）会读取这个
字段并直接发送终端输入；网页版保留“填入后再按回车”的交互，因此该字段目前
只影响保存的数据，不影响自动执行。

### 20.6 验证

* 单元测试 `test/mechanics.test.ts`：1 基替换、越界保留、`[p#0]`/非数字保留、
  前导零、空参数、最大 N、删除分类上移、毫秒取整；`npm test` 17 项全过。
* 浏览器（`checks/commands-pass/`，1280×800 与 1440/390）：
  * 9 条命令、4 个分类正常渲染，新增的 `[p#1]` 示例卡片显示“需要 1 个参数”；
  * 点“发送”弹出参数框；填入 `22` 后预览为
    `ss -lntp | grep ":22"`；
  * 新建分类「测试分类」后 chip 与 `debuginssh.v3.commandFolders` 同时出现，
    刷新后仍在；选中后删除，chip、存储和对话框状态都恢复，命令未删除。
* `npm run build` 通过（本次产物 `index-BHkmQ6BX.js`）。

---

## 21. v1.0.2 — 11 open issues (2026-11-30)

This pass implements the eleven issues opened after v1.0.1 (#10–#20). The
values that decide behaviour live in `src/features.ts` (pure helpers, covered by
`test/features.test.ts`), `src/config.ts` (profile schema) and the components.

| Issue | Cause / gap in v1.0.1 | Change |
|---|---|---|
| #10 | The connection dialog only offered groups that already existed and the new-connection default was the literal `生产环境`; an empty profile had no way to name a group. | The dialog now has a free-text `分组 / 所属类型` input backed by a `<datalist>` of existing groups. Saving a new name adds it to the connection record, the filter chips and the home overview. |
| #11 | `.log-line` used a fixed `line-height: 1.72` and 3 px vertical padding. | `--term-line-height` (default **1.12**, range 1–2) plus 1 px padding. Settings → 终端行距 has four presets and a slider; the value is persisted as `termLineHeight`. |
| #12 | The log was a flat list; there was no command boundary, collapse action or staging area. | Each submitted command writes a `unitCommand` marker (`beginUnit`); `buildLogUnits()` groups the following rows into a unit. The terminal renders one collapsible card per unit with hover actions 暂存 / 导出 / 复制 / AI, plus 全部折叠 / 全部展开. Staging is persisted (`staging`), searchable, deletable, exportable per item or all at once. |
| #13 | `RichText` tokenised URLs but rendered them as `<span>`; consecutive rows always repeated time/level/source. | URL tokens render as `<a target="_blank" rel="noreferrer noopener">`. `groupLogLines()` hides metadata on consecutive INFO rows of the same source; ERROR / WARN rows keep their own metadata and now colour the message text as well. |
| #14 | `COMMAND_TEMPLATES` seeded nine demo commands and four demo folders on first run. | Both default arrays are empty. Existing profiles keep their saved commands through `hydrateCommandTemplates` / `hydrateCommandFolders`; a fresh release install opens empty. |
| #15 | Only connections could be imported/exported; there was no profile schema or migration path. | `src/config.ts` exports all 32 non-secret `debuginssh.v3.*` keys under a versioned envelope (`configVersion: 2`). Import validates each key, ignores unknown keys, fills absent new keys with defaults, and reloads. `ensureConfigDefaults()` runs at start-up and only fills absent keys, so an upgrade inherits existing choices. Passwords are excluded. |
| #16 | The shell painted an opaque `--canvas`. | `BackgroundSettings { image, opacity, blur }`; the image is resized to ≤1920 px and JPEG-compressed in `src/background.ts`, stored as a data URL, and drawn in a fixed `.app-background` layer behind the app. Settings offers pick/replace/remove plus 0–100 % opacity and 0–40 px blur. |
| #17 | No notification path for errors. | `errorSoundEnabled` defaults **false**. When on, a 660 Hz sine at gain 0.035 plays for 0.12 s on a new ERROR line, throttled to once per 2 s; it is created with Web Audio and never loads an external file. |
| #18 | The filter box kept no history and had no keyboard selection. | `filterHistory` (max 20, newest-first, de-duplicated) is saved in `src/features.ts` and stored. The filter box remembers Enter submissions, opens a dropdown with ↑/↓ + Enter, and the history button shows all entries even when the current query only matches some. |
| #19 | No AI path. | Settings → AI 分析 enables a user-configured headless command (default `dsh headless`) and timeout (20–900 s). `buildAiPrompt()` sends the unit/staged content on **stdin** to `/api/ai/analyze`; the Node bridge (`spawn` with shell + kill timer), the Tauri command (`ai_analyze`) and the native local service (`ai/analyze`) all feed stdin and cap the answer. The unit and staging panels show a pulsing loading state and then a click-to-open result with copy. |
| #20 | `defaultOverviewPreferences()` returned all four sections visible, and `normalizeOverviewPreferences` preserved that. | New installs default to **最近连接 only**. `migrateOverviewPreferences()` runs once for profiles without `overviewDefaultsVersion: 2`: the old untouched all-visible default becomes recent-only; a profile with any custom choice is left alone. |

### 21.1 Verification

* `npm test` — 25/25: the original 17 plus 8 feature tests (line height,
  background clamps, filter history, INFO grouping, unit split/status,
  staging normalisation, AI prompt/settings, overview migration).
* `npm run build` — `tsc -b && vite build` passes.
* Browser/CDP at 1440×900 and 390 (`checks/new-issues/`):
  * units split on `printf …` and `echo …`, 全部折叠 leaves 3 headers / 0 bodies,
    暂存 adds one item whose preview matches the unit, search/export/delete render;
  * `grouped` rows hide the repeated time/level/source; `https://example.com/health`
    is an anchor with `target="_blank"`;
  * AI result renders `AI-ANALYSIS-OK` from a stub headless command;
  * custom group `客户 A` appears on the card and filter chip;
  * background picker stores a data URL and mounts `.app-background`;
  * config export writes `configVersion: 2` with 33 keys and no commands; importing
    it with `theme: light` reloads into the light theme;
  * an old all-visible overview with no `overviewDefaultsVersion` reloads to only
    `最近连接`.


---

## 22. v1.0.3 — six follow-up reports (2026-11-30)

This pass fixes the six issues opened after v1.0.2 (#21–#26). The root causes
were all in the rebuilt layer, not in the original binary:

| Issue | Cause | Change |
|---|---|---|
| #21 | The connection sheet always rendered the SSH key/password block, even when Telnet was selected. Telnet logs in at the remote prompt, so a profile must not collect either. | Added `connectionAuthMode()` in `features.ts`: SSH → `ssh`, FTP → `password`, Telnet → `none`. The sheet now hides the key/password block for Telnet and shows an explanatory note; FTP shows only the password option. `changeType()` and `save()` normalise a non-SSH profile to `auth: 'password'`. Testing a Telnet profile opens/closes a real Telnet probe instead of sending SSH credentials; FTP says testing is SSH/Telnet-only. |
| #22 | The page could be newer than the installed local helper. An old helper (the running 1.0.0 companion has no `ai` capability) answered `POST /api/ai/analyze` with 404 `未知的接口`, and the UI printed that raw text. | Both companions now advertise `ai: true` in `/api/health`; `aiSupported()` checks it. `analyze()` refuses before sending and shows “本地服务版本较旧…请点右上角「一键启动服务」重新下载并启动最新版本”, and `friendlyServiceError()` maps any stale 404 to the same instruction. The bridge/local-service fallback message also explains the version gap. |
| #23 | `.log-level` had a fixed 20 px badge with `line-height: 20px` while `.log-line` used the dense `--term-line-height` (14 px at 12.5 px). The badge glyph therefore sat lower than the time/source text. | The badge is now an inline flex box sized to the line box (`calc(var(--term-font) + 4px)`, 16 px at the default), with the glyph centred and a −2 px optical offset. Range measurements show level/source/time text centres identical (e.g. 286.50 / 286.50 / 286.50 px). |
| #24 | The command-unit toolbar could fold/expand all cells but had no way to search the commands. | Added a `unit-search` input beside 全部折叠 / 全部展开. `filterLogUnits()` matches the command that opened each cell (case-insensitive, trimmed); the counter becomes `visible / total`, a clear button restores everything, and an empty state offers 清除命令搜索. On ≤900 px the search takes its own full-width row. |
| #25 | `.home-clean .home-sub` had `max-width: 640px` but no auto side margins, so the 640 px block started at the left of the 880 px column and its centred text sat 120 px left of the title centre. | `margin-left/right: auto` + `text-align: center`. Measured at 1440 px: title, subtitle and inner column all centre on 720 px; at 390 px all centre on 195 px. |
| #26 | Applying a picture stored the data URL and mounted `.app-background`, but `.tab-content` painted an opaque `var(--canvas)` layer above it, so only the title bar showed the picture. | `.app.has-background .tab-content` is transparent; the terminal keeps an 86 % wash for readability; `.app-background::after` adds a 42 % canvas scrim so a bright picture at 100 % opacity still leaves text legible. Verified with a test SVG: the layer is mounted, `.tab-content` background is `rgba(0,0,0,0)`, and the screenshot shows the picture. |

### 22.1 Verification

* `npm test` — 28/28 (25 previous + Telnet/FTP auth mode, unit-command filtering,
  stale-service error mapping); `npm run build` passes (`index-CcPARE1A.js`).
* Browser (Edge headless via CDP, page served by the new companion on 17823):
  * Telnet selected → no `SSH 密钥`, no key path, note “Telnet 没有独立的认证配置”;
  * old 1.0.0 companion at 17822 + AI enabled → clicking AI shows the upgrade
    message, not `未知的接口`;
  * three commands produce 4 cells; searching `df` leaves `1 / 4 个命令单元`
    and only the `df -h` cell; `missing` shows the empty state;
  * level/source/time text centres match exactly; 1440 and 390 layouts captured;
  * wallpaper test: `.app-background` mounted, tab background transparent,
    picture visible at 45 % opacity with the scrim.
* Screenshots: `checks/v103-home.png`, `v103-telnet-auth.png`,
  `v103-wallpaper.png`, `v103-unit-search.png`, `v103-stale-ai.png`,
  `v103-align-1440.png`, `v103-mobile-terminal.png`, `v103-mobile-home.png`.


---

## 23. Diagnostic log categories (UiPreferences +0x740)

This pass decompiled the logging-category model that sits behind the rebuilt
Settings → 诊断与更新 section. The setting key is
**`diagnosticLogCategories`**, confirmed in the `UiPreferences` serializer blob
at `0x402e60` (next to `basicLoggingEnabled` and
`diagnosticLogDefaultsVersion`). It is a JSON object of `string -> bool`.

### 23.1 Functions read

| Address | Symbol | What it establishes |
|---|---|---|
| `0x2780f80` | `LogCategory::from_component` | the exact category name spellings and their enum indices |
| `0x2781370` | `LogCategory::from_name` | trim, ASCII-lowercase, then `from_component`; unknown → `other` |
| `0x19da500` | `app_get_ui_preferences` | the 14-entry default table and all-false defaults |
| `0x2100bf0` | default-categories `BTreeMap::from_iter` | the table at `0x35064d8` is a slice of 14 `&str` |
| `0x1fb89b0` | `preferences::set_preferences` | packs the 14 bools into bits 0–13 and global logging into bit 14 |
| `0x1fb9ec0` | `preferences::normalize_categories` | starts from the 14 defaults, overlays the stored map |
| `0x1fb96f0` | `preferences::migrate_categories` | the legacy `0x3feb` defaults are reset once |
| `0x19e3d90` | `normalize_ui_preferences` | version 0/1 of `diagnosticLogDefaultsVersion` becomes 2 |
| `0x2798360` | `logging::dispatch_event` | consumes the packed mask when deciding whether to emit |

Each was read with `native_function_pseudocode`; the table bytes, the mask
constant and the version constant were then re-checked with
`native_bytes_show` / `native_function_disassemble` (instruction addresses
quoted below). As in earlier passes Ghidra could not open this binary, so the
pseudo-C is the built-in clean-room lifter's and every rule below is anchored to
an instruction or data address.

### 23.2 The 14 category ids

`app_get_ui_preferences` builds the default map from two addresses,
`rsi = 0x35064d8` and `rdx = 0x35065b8` (`0x19da6d4`/`0x19da6db`). The
difference is `0xe0 = 224` bytes; each `&str` is 16 bytes, so the table has
**14 entries**. The file bytes at `0x35064d8` hold the lengths; the pointers are
supplied by `R_X86_64_RELATIVE` relocations. Reading both gives, in native
order:

| # | id | length | table pointer |
|---|---|---|---|
| 0 | `app` | 3 | `0x141d969` |
| 1 | `workspace` | 9 | `0x141d96c` |
| 2 | `connection` | 10 | `0x141d975` |
| 3 | `terminal` | 8 | `0x3f9898` |
| 4 | `monitoring` | 10 | `0x141d97f` |
| 5 | `performance` | 11 | `0x141d989` |
| 6 | `files` | 5 | `0x141d994` |
| 7 | `transfer` | 8 | `0x3f9ce8` |
| 8 | `storage` | 7 | `0x141d999` |
| 9 | `security` | 8 | `0x3f9640` |
| 10 | `updates` | 7 | `0x141d9a0` |
| 11 | `integration` | 11 | `0x141d9a7` |
| 12 | `logging` | 7 | `0x141d9b2` |
| 13 | `other` | 5 | `0x141d9b9` |

`LogCategory::from_name` (`0x2781370`) trims whitespace
(`core::str::trim_matches`), ASCII-lowercases the remainder, then calls
`from_component`; unknown names return `13` (`other`). `from_component`
(`0x2780f80`) matches by length and then exact bytes, e.g.:

```
length 3 : app -> 0, ssh -> 2, ftp -> 2, mcp -> 11
length 5 : fonts/panic -> 0, russh -> 2, local -> 3, files -> 6
length 7 : metrics -> 4, storage/profile -> 8, updates -> 10, logging -> 12
length 8 : renderer -> 1, terminal -> 3, transfer -> 7, security -> 9
length 9 : workspace -> 1, ssh-probe -> 2
length 10: performance -> 5, local-files -> 6, integration -> 11
length 11: russh_sftp/connection -> 2, monitoring -> 4
```

This is why `ssh`, `ftp`, `russh_sftp` and `connection` all share the
`connection` bucket and `renderer` / `workspace` share `workspace`: the UI
shows 14 buckets, not one bucket per module.

### 23.3 Defaults: all 14 are off

The default-categories closure writes the tuple `(String, bool)` with the bool
byte at `+0x18` set to **0**:

```
0x2715540  mov [rax+r15*2], r12
0x2715544  mov [rax+r15*2+8], r13
0x2715549  mov [rax+r15*2+0x10], r12
0x271554e  mov byte ptr [rax+r15*2+0x18], 0
```

So `diagnosticLogCategories` defaults to all 14 ids present with `false`. The
separate `basicLoggingEnabled` boolean (UiPreferences `+0x75e`, default true) is
the global switch; the per-category flags are opt-in category logging.

`normalize_categories` (`0x1fb9ec0`) first materialises the 14 defaults and then
overlays the stored map, so an upgrade that lacks the key gets the 14-id
all-false map rather than an empty object. The native `BTreeMap` would also
retain unknown keys; the rebuild keeps only the 14 known ids because they have
no UI.

### 23.4 Bitmask packing

`set_preferences` (`0x1fb89b0`) looks up each category by name and packs the
bools into one 32-bit `ENABLED_CATEGORIES` value. The final block
(`0x1fb9510` onward) is:

```
eax = stack_44           ; basicLoggingEnabled argument
eax <<= 14               ; global switch at bit 14
eax += stack_40          ; app            bit 0
eax += stack_58 * 2      ; workspace      bit 1
eax += stack_50 * 4      ; connection     bit 2
eax += stack_48 * 8      ; terminal       bit 3
ecx  = stack_3c << 4     ; monitoring     bit 4
edx  = stack_38 << 5     ; performance    bit 5
eax  = stack_34 << 6     ; files          bit 6
ecx  = stack_30 << 7     ; transfer       bit 7
eax  = stack_2c << 8     ; storage        bit 8
eax  = stack_28 << 9     ; security       bit 9
eax  = stack_24 << 10    ; updates        bit 10
eax  = stack_20 << 11    ; integration    bit 11
eax  = stack_1c << 12    ; logging        bit 12
eax  = [r15+rbx+0x114] << 13 ; other      bit 13
```

So the mask layout is **bits 0–13 = the 14 categories in table order, bit 14 =
`basicLoggingEnabled`**. `dispatch_event` (`0x2798360`) reads the same global
`ENABLED_CATEGORIES`; its first test is `ecx = r14d >> 14; ecx &= 1`, i.e. the
global switch, and the category bits are then tested with `bt r14d, eax`.

### 23.5 Legacy defaults and the one-time reset

The pre-version-2 defaults were **not** all off. `migrate_categories`
(`0x1fb96f0`) writes a 32-bit legacy mask and compares every category against
it:

```
0x1fb96f7  rax = 0x160100003feb
0x1fb96ff  mov [rsp+0x3c], rax       ; low dword = 0x00003feb
...
0x1fb9820  al  = stored_bool ^ legacy_bit
           if ((al & 1) == 0) continue
           else return default_categories()
```

The low 14 bits of `0x3feb` are:

| bit | category | old default |
|---|---|---|
| 0 | app | on |
| 1 | workspace | on |
| 2 | connection | **off** |
| 3 | terminal | on |
| 4 | monitoring | **off** |
| 5 | performance | on |
| 6 | files | on |
| 7 | transfer | on |
| 8 | storage | on |
| 9 | security | on |
| 10 | updates | on |
| 11 | integration | on |
| 12 | logging | on |
| 13 | other | on |

The migration only runs for an old `diagnosticLogDefaultsVersion`:
`normalize_ui_preferences` (`0x19e3d90`) rewrites 0/1 to **2** and leaves newer
values alone. The rule applied by the rebuild is therefore:

```
if storedVersion < 2
   and the stored object has exactly 14 keys
   and its 14-bit mask == 0x3feb:
       replace it with the all-false defaults
otherwise keep the stored booleans
```

Note the reset is all-or-nothing: a legacy map that differs from `0x3feb` in
any bit is kept as stored (the native loop returns only when every category
matches the old default).

### 23.6 Applied in the rebuild

* `src/mechanics.ts` now exports `LOG_CATEGORIES` (the 14 native ids in table
  order), `LOG_CATEGORY_LABELS` (Chinese display names only; the ids are the
  native strings), `defaultLogCategories()`, `normalizeLogCategories()`,
  `logCategoryMask()`, `LEGACY_LOG_CATEGORY_DEFAULTS_MASK = 0x3feb` and
  `migrateLogCategories(input, storedVersion)`.
* `src/components/Settings.tsx` → 诊断与更新 now renders the 14 categories as
  chips with 全部开启 / 全部关闭, a live mask readout (`0x0000` by default),
  and a note quoting `0x3feb` and `0x1fb96f0`. The toggle state is saved under
  `debuginssh.v3.logCategories`; `diagnosticLogDefaultsVersion` is written as 2
  once the section mounts.
* `src/config.ts` includes both keys in the personal profile schema
  (`PERSONAL_CONFIG_KEYS`), defaults them to the all-false map / version 2, and
  normalizes an imported category object through `normalizeLogCategories`.
* `test/mechanics.test.ts` covers the 14-id order, the mask packing, unknown
  key rejection and the 0x3feb reset (only below version 2).

**Limit, stated plainly:** the browser build has no native diagnostic log file
writer, so these flags do not filter a log file yet. What *is* native is the
model itself — the 14 ids, all-off defaults, mask packing, normalizer and the
version-2 legacy reset — and those are the values the settings screen reads and
persists. The original consumes the same mask in `dispatch_event`
(`0x2798360`); a browser writer would use `logCategoryMask()` the same way.

### 23.7 Verification

* `npm test` — **32/32 pass** (28 previous + 4 category tests).
* `npm run build` — `tsc -b && vite build` passes; the build emitted
  `dist/assets/index-Coysypu8.js` and `dist/assets/index-DTRxbdoY.css`.
* Browser/CDP check against the built page: Settings → 诊断与更新 shows all 14
  chips off and **`0x0000`**; toggling `app` and `other` reads **`0x2001`**;
  全部开启 reads **`0x3fff`**; 全部关闭 returns to **`0x0000`**; the choice is
  written to `debuginssh.v3.logCategories`. A seeded legacy map with mask
  `0x3feb` and `diagnosticLogDefaultsVersion: 1` reloaded as all-off, and the
  stored version was rewritten to **2**.
* Screenshot: `checks/v104-log-categories.png` (772×496) shows the 14 chips in a
  four-column grid (all 14 visible, no clipped row), the live mask readout and
  全部开启 / 全部关闭, with `应用` and `其他` highlighted at `0x2001`.
* Accessibility evidence for the `0x2001` state: `ev_7dd590f2…` (the
  `诊断与更新` section exposes `diagnosticLogCategories（UiPreferences +0x740）…
  掩码 0x2001`).

## 24. v1.1.0 — the nine new reports (#27–#35)

This pass fixes the reports opened after v1.0.3. Most of them are product
behaviour rather than native constants; where the original defines a rule, it
is named, and where the rebuild deliberately differs it is stated.

### 24.1 Port 0 means "protocol default" (#27)

The native `port_from_profile` (`0x1a0fd30`) accepts only **1..=65535** and
otherwise uses a caller-supplied fallback. The report asked for the field to
accept 0, so the editor now stores 0 explicitly instead of rewriting it to 22,
and 0 is resolved at connect time:

| type | 0 resolves to |
|---|---|
| SSH/SFTP | 22 |
| Telnet | 23 |
| FTP | 21 |

`normalizeStoredPort()` keeps 0..65535 (rounding, blank/invalid → 0);
`resolveConnectionPort()` maps 0 to the table above; `connectionPortLabel()`
shows `默认 22/23/21` on cards and in the dialog preview. Settings → 默认端口
also accepts 0 and is now actually the prefill for a new connection (the old
build saved it but always started at 22). The port input is a text draft, so it
can be cleared, typed as 0, and shows the exact value that will be saved.

### 24.2 Telnet test vs. an SSH port (#28)

A TCP connect is not proof of a Telnet server. The dialog's Telnet test now
opens the socket, waits up to 700 ms for the greeting, and reports:

* `SSH-x.y` / `Invalid SSH identification string.` → “该端口运行的是 SSH
  服务…，不是 Telnet”
* anything else → “Telnet 服务可达 · Nms · <first line>”

The same detector (`looksLikeSshService`) runs in a live Telnet tab: when the
first lines are an SSH banner, the log adds a warning that the server will hang
up and the connection type or port should be changed. This is exactly the
sequence in the report (`SSH-2.0-OpenSSH_10.5` followed by `Invalid SSH
identification string.` and a disconnect).

### 24.3 The terminal uses the same wallpaper transparency (#29)

`.app.has-background .terminal-view` used to add
`color-mix(terminal-bg 86%, transparent)`, while every other page left
`.tab-content` fully transparent. The override now sets the terminal view to
`transparent`, so the same picture is equally visible; the units keep their own
34 % panel tint for text.

### 24.4 Markdown answers, saved results and the AI menu (#30–#32)

* **#30** `src/markdown.tsx` renders model output as Markdown without injecting
  HTML: headings, paragraphs, ordered/unordered lists, tables with alignment,
  fenced code with a language badge, blockquotes, rules, links (http/https
  only), bold/italic/strike/inline code, and the ❌/⚠️/✅ markers as coloured
  spans. The renderer had a real recursion bug during the first browser run: a
  shared global inline regex was reset by the recursive emphasis call, so the
  outer loop re-matched forever. It now creates a matcher per call; that is why
  the final build must be used for the browser check.
* **#31** results are kept per unit in a `Set` instead of one shared
  `openAnalysis` slot, so opening a second analysis no longer closes the first.
  Finished results are persisted under `debuginssh.v3.aiAnalysisRecords`
  (`normalizeAiRecords`, newest 80), and the menu shows 查看分析结果 / 重新分析
  when a saved result exists. Unit ids are stable while output streams; the
  single `session` unit is keyed by a content hash so an old session's analysis
  cannot reappear in a new one.
* **#32** the AI button is now a menu rendered through a portal (the unit card
  clips overflow, so an inline popover was invisible): 分析 / 重新分析 /
  美化排版… / 重新美化…. 美化 asks for a request (prefilled with
  “用表格汇总关键数据…” plus three presets), sends
  `buildAiBeautifyPrompt()` (keep every line, at least one table, ❌/⚠️/✅,
  inline code, no HTML) and renders the answer through the same Markdown view.

### 24.5 A real PTY in the Node companion (#33)

`ls` printed one name per line because `bridge/server.mjs` spawned the shell
with pipes; `isatty()` was false, so `ls` chose its one-per-line mode. The Node
companion now starts a real PTY through Python's standard `pty` module
(`LOCAL_PTY_SCRIPT`): the parent copies stdin↔master, forwards resize requests
from fd 3, and sends SIGWINCH; it falls back to the old pipe shell only when no
`python3`/`python` exists (Windows uses the native helper's ConPTY). The health
payload reports `pty: true/false`.

The client also stops opening every shell at a fixed 120×32:
`measureTerminalSize()` measures the log area and the terminal font with a
canvas, subtracts the metadata columns, and calls
`local_shell_resize` / `ssh_shell_resize` / `telnet_resize` on mount and on
`ResizeObserver` changes. Verified through the API: at 150 columns `ls` returns
one space-separated line; resizing to 60 columns changes the wrap width.

### 24.6 Git repository facts in the file manager (#34)

Each pane runs one read-only command through the existing exec endpoint:

```
git -C <path> rev-parse --show-toplevel
git -C <path> status --porcelain=v2 --branch
git -C <path> log -1 --format="%h%x1f%an%x1f%ar%x1f%s"
```

with markers between sections. `parseGitStatus()` reads `branch.head`,
`branch.upstream`, `branch.ab`, counts staged (`X`), modified (`Y`), untracked
(`?`) and conflicted (`u`) entries, and the last commit. The pane shows a
compact bar (branch, upstream, ↑ahead/↓behind, counts, short hash + relative
time) only when the directory is inside a repository; a non-repository or a
host without git leaves it hidden. The command builder quotes Unix and Windows
paths and never writes to the repository.

### 24.7 AI analysis for a failed connection (#35)

A failed connect / a lost session now sets `connectFailure`; the terminal shows
a “连接失败” card with the error, 重新连接 and **AI 分析失败原因**. The prompt
(`buildAiFailurePrompt`) includes type, `user@host:port`, the error and the last
60 log lines, and asks for a Markdown conclusion, a cause table and ordered
checks. The result uses the same saved-result map and Markdown panel.

### 24.8 Verification for this pass

* `npm test` — **39/39 pass** (36 previous + 3 git tests; features tests grew to
  cover port resolution, SSH-banner detection, Markdown prompts and saved AI
  records).
* `npm run build` — passes with `dist/assets/index-BYyUT_aN.js` / `index-BqRyC_Bi.css`.
* Browser/CDP runs against the built page with a mock AI responder:
  * local terminal `ls` at a 1440 px window prints all names on one line;
  * the AI menu is visible (portal at `left 1235 / top 278.5`, 205×151) and
    shows 查看分析结果 / 重新分析 / 查看美化结果 / 重新美化…;
  * analysis renders 3 headings, a 4-row table, a code block and coloured
    ✅/⚠️/❌ markers; a beautify run returns its own Markdown report;
  * with a background picture at opacity 1, `.terminal-view` computes
    `rgba(0, 0, 0, 0)` exactly like `.tab-content`;
  * the file pane shows the git bar `main | 未暂存 16 | 未跟踪 3 | 9373dc3`;
  * a refused connection shows the failure card, and its AI button renders the
    Markdown analysis.
* Screenshots: `checks/v110/ai-menu2.png`, `ai-analysis.png`,
  `ai-beautify-dialog2.png`, `connect-failure-ai.png`,
  `terminal-background.png`, `transfer-git.png`,
  `telnet-ssh-detect.png`.

## 25. 终端输出流控：16 KiB 批次、8 批/标签、30 秒告警（0x28374d0）

本次反编译的是重建版“交互终端”背后的原生输出队列。原程序的 PTY 输出不会
无限堆在内存里：`OutputQueue::enqueue` 给每个标签维护若干批次，队满时丢弃
最旧的待显示输出，并在终端里追加一条说明。重建版此前只按 5000 行静默截断，
既没有原生上限，也没有告诉用户丢了什么；本次把这条规则补上。

### 25.1 本次读取的函数

| 地址 | 符号 | 作用 |
|---|---|---|
| `0x28374d0` | `<OutputQueue>::enqueue` | 按标签合并批次，检查 16 KiB / 8 批 / 127 批上限，返回是否接收 |
| `0x2130210` | `<TerminalOutputSubscription>::enqueue` | 调用上面的队列；失败时写 “window display queue saturated window=” 告警 |
| `0x212fa50` | `<TerminalOutputSubscription>::should_warn` | 告警节流：距上次超过 29 秒才再次返回 true |
| `0x1a09760` | `append_local_output_chunk` | 把丢弃字节数格式化成终端里的提示；必要时追加 alternate-screen 提示 |
| `0x1a09a20` | `queue_local_terminal_output` | 解析 OSC/转义序列后把输出块 `try_send` 到有界通道；通道满时记 WARN |
| `0x1a06bd0` | `run_pty_loop` | 本机 PTY 循环：`recv_timeout` 为 50 ms，窗口尺寸变化时才 resize |

### 25.2 一个批次最多 16 KiB（`0x28374d0`）

同一标签已有批次时，先取该批次当前长度，再加上新数据长度：

```asm
0x2837732  mov  rsi, [r13+0x28]   ; 当前批次长度
0x2837736  mov  rax, [rsp]        ; 新数据长度
0x283773a  add  rax, rsi
0x283773d  cmp  rax, 0x4001
0x2837743  jae  0x2837783         ; ≥ 16385 → 不开新批次，走“已满”分支
```

因此单个批次最多 **16 384 字节（0x4000）**；再多的数据必须放进另一个批次。

### 25.3 每个标签最多 8 批，整个队列最多 127 批

当没有可追加的批次时，函数统计该标签已有的批次数；超过 7 就拒绝：

```asm
0x283788e  cmp  qword ptr [rsp+0x10], 0x7f   ; 整个队列的批次数
0x2837894  ja   0x28378b8                   ; > 127 → 饱和
0x2837896  cmp  rbx, 7                       ; 该标签已有的批次数
0x283789a  ja   0x28378b8                   ; > 7 → 饱和
0x2837c44  mov  al, 1                        ; 接受
0x2837c46  ...                               ; 返回 bool
```

由此得到两个上限：

- **每标签**：8 批 × 16 KiB = **131 072 字节**待显示输出；
- **全部标签**：127 批 × 16 KiB = **2 080 768 字节**。

`enqueue` 返回 `true` 表示已接收；返回 `false` 时
`TerminalOutputSubscription::enqueue` 会写一条
“window display queue saturated window=…” 的 WARN。

### 25.4 告警节流：30 秒（`0x212fa50`）

`should_warn` 读取上次告警的时间戳，与当前时间比较：

```asm
0x212fb1b  call [0x35abab0]     ; Instant::elapsed
0x212fb24  cmp  rax, 0x1d       ; 29 秒
0x212fb28  jbe  0x212faa1       ; ≤ 29 s → 不再告警
```

也就是 **至少间隔 30 秒**才允许下一次告警（`0x1d` = 29 秒，严格大于才通过）。

### 25.5 丢包提示的原文（`0x1a09760`）

`append_local_output_chunk` 在发现 `LocalOutputChunk` 带丢弃计数（结构体
`+0x18`）时，用 `0x3d0de8` 的格式串生成一行：

```text
\r\n[FileTerm: local terminal output dropped % bytes while the renderer was busy]\r\n
```

如果该块的 alternate-screen 标志（`+0x20`）为真，再追加 `0x13fcf90` 处
143 字节（`0x8f`）的提示：

```text
\r\n[FileTerm: dropped output may include alternate screen transitions; terminal state may be inconsistent — run `reset` or Ctrl+L to resync]\r\n
```

`queue_local_terminal_output`（`0x1a09a20`）用有界通道的 `try_send` 投递
输出块；投递失败时只记 WARN，不阻塞 PTY 读取。`run_pty_loop`（`0x1a06bd0`）
的命令轮询超时为 `0x2faf080` 纳秒 = **50 ms**，窗口尺寸未变化时不重复 resize。

### 25.6 重建版怎么用

| 位置 | 改动 |
|---|---|
| `src/mechanics.ts` | 新增 `TERMINAL_OUTPUT_BATCH_BYTES=16384`、`TERMINAL_OUTPUT_MAX_BATCHES_PER_TAB=8`、`TERMINAL_OUTPUT_BUDGET_BYTES=131072`、`TERMINAL_OUTPUT_MAX_BATCHES=127`、`TERMINAL_OUTPUT_WARN_INTERVAL_MS=30000`；`terminalOutputDropNotice()`、`TERMINAL_OUTPUT_RESYNC_NOTICE`、`utf8ByteLength()`、`hasAlternateScreenTransition()`、`capTerminalOutput()` |
| `src/components/Terminal.tsx` | 日志不再是 `slice(-4000)` 静默截断：`capTerminalOutput` 按 128 KiB 预算保留最新输出，丢弃时最多每 30 秒追加原生丢弃提示；丢弃区间含 `ESC [?1049/?1047/?47` 时追加 resync 提示。4000 行只作为 React 列表安全上限 |
| `bridge/server.mjs` | `feedShell` 使用同一 128 KiB 预算（另保留 5000 行安全上限），按原生文案生成提示；提示不存进 `lines`，而是随下一次 `shellSnapshot` 交付，避免快速输出把提示本身挤出窗口；丢弃告警 30 秒一条 |
| `src-tauri/src/ssh.rs` | `ShellBuffer` 增加 `dropped_bytes` / `alternate_dropped` / `last_drop_warn` / `pending_notices`；`cap_shell_output()` 与 Node 桥接层同规则，SSH、本机 PTY、Telnet 三条读取路径共用 |

### 25.7 验证

- `npm test`：45/45 通过，新增 6 条终端流控测试（预算常量、UTF-8 字节数、
  保留最新行、alternate-screen 识别、提示原文、超长单行不被清空）。
- 端到端：在本机 sshd 上打开真实 PTY，执行
  `printf '\033[?1049h'; seq 1 60000; printf '\033[?1049l'`，1.5 秒后再读：
  终端收到 `[FileTerm: local terminal output dropped … bytes while the renderer
  was busy]`（本次约 31.8 万字节）和 resync 提示；保留输出约 30 KB（5000 行安全上限先
  触发），说明字节预算与行数保护都在工作。本机 PTY（`local/shell/*`）用同一
  段桥接代码做了同样的 60000 行测试，同样收到两条提示。
- `npm run build`：tsc + Vite 通过。

### 25.8 仍然没有恢复的

- 原程序还有“127 批全局队列”和“渲染器 ack 后释放批次”的机制；网页桥接层
  每个标签只有一个读取游标，没有跨标签的全局队列，所以 127 批上限只记录在
  `TERMINAL_OUTPUT_MAX_BATCHES` 里，没有对应的全局调度器。
- 原生丢弃提示是“每个丢弃块一条”；重建版为避免刷屏，把提示更新为累计字节数
  并最多 30 秒一条。文案、字节计数和 alternate-screen 条件与原生一致，频率
  是重建版的呈现选择。

---

## 26. 终端渲染器与更新通道（UiPreferences +0x30 / +0x5a8）

本节记录本次反编译新增的两个 `UiPreferences` 字段。两者都是字符串、都走
`normalize_ui_preferences`（`0x19e3d90`）的“精确匹配 + 回退”逻辑，但默认值和
回退值并不相同：渲染器默认 `webgl`、回退 `dom`；更新通道默认和回退都是
`beta`。

### 26.1 本次读取的函数与指令

| 地址 | 符号 / 角色 | 读到了什么 |
|---|---|---|
| `0x19da500` | `app_get_ui_preferences` | 新配置的默认值：`terminalRenderer = "webgl"`、`updateChannel = "beta"` |
| `0x19da6ce` | 同上，内联常量 | `mov dword ptr [rax], 0x67626577` → 小端 `"webg"`，随后写入 `'l'` |
| `0x19da781` | 同上，内联常量 | `mov dword ptr [rax], 0x61746562` → `"beta"` |
| `0x198a390` | `UiPreferences::serialize` | 字段顺序；`0x198a480/0x198a484` 读 `+0x38/+0x40`，`0x198a4ad` 写键名 |
| `0x198b563` / `0x198b56a` | 同上 | 读取 `updateChannel` 的指针/长度 `+0x5b0/+0x5b8` |
| `0x198b571` | 同上 | `lea rsi, [0x403494]` → 13 字节键名 `"updateChannel"` |
| `0x3f3c20` | `"terminalRenderer"` | 16 字节的序列化键 |
| `0x19e3ed7` | `normalize_ui_preferences` | `mov ecx, 0x67626577` → 比较 `"webg"` |
| `0x19e3f15` | `normalize_ui_preferences` | `mov word ptr [rax], 0x6f64` + `'m'` → 回退 `"dom"` |
| `0x19e42d8` | `normalize_ui_preferences` | 读取 `updateChannel` 的指针/长度 `+0x5b0/+0x5b8` |
| `0x19e42f2` | `normalize_ui_preferences` | `mov ecx, 0x62617473` → 比较 `"stab"`（`"stable"`） |
| `0x19e4338` | `normalize_ui_preferences` | `mov dword ptr [rax], 0x61746562` → 回退 `"beta"` |
| `0x198b6b9` | `UiPreferences::serialize` | `filePanelRememberRatio`（`+0x765`）走 `serialize_entryeb`，即 **bool** |

### 26.2 `terminalRenderer`（`+0x30`）

`UiPreferences` 的前三个字段是三个 `String`。序列化器开头的读取顺序是：

```text
0x198a3cc  mov r15, [rbx+8]       ; theme 的指针
0x198a3d0  mov r12, [rbx+0x10]    ; theme 的长度
0x198a3d4  lea rdx, [0x4033bd]    ; "theme"（5 字节）
0x198a416  mov r15, [rbx+0x20]    ; locale 的指针
0x198a41e  lea rdx, [0x403404]    ; "locale"（6 字节）
0x198a480  mov r15, [rbx+0x38]    ; terminalRenderer 的指针
0x198a484  mov r12, [rbx+0x40]    ; terminalRenderer 的长度
0x198a4ad  lea rdx, [0x3f3c20]    ; "terminalRenderer"（0x10 = 16 字节）
```

所以字段顺序是 **`theme` (+0x00) → `locale` (+0x18) → `terminalRenderer`
(+0x30)**，紧接着才是序列化器在 `0x198a4ef` 读取的
`terminalFontWeight`（`+0x75c`）。

`app_get_ui_preferences` 为新配置构造的值是 5 字节 `webgl`：

```text
0x19da6ce  mov dword ptr [rax], 0x67626577   ; "webg"
           (随后的字节写入)                   ; 'l'  → "webgl"
```

`normalize_ui_preferences` 的规则只有两条：

```text
0x19e3ed7  mov ecx, 0x67626577
           cmp/xor ...                       ; 长度 5 且等于 "webgl" → 保留
0x19e3f15  mov word ptr [rax], 0x6f64
           mov byte ptr [rax+2], 0x6d        ; 其他任何值 → "dom"
```

因此：

- 合法值：**`webgl`**、**`dom`**（大小写敏感、精确匹配）。
- 新配置默认：**`webgl`**。
- 非法值、缺失值：**`dom`**。注意回退值不是默认值，这是原版有意的不对称。
- 保存时 `app_set_ui_preferences`（`0x19db300`）会先归一化再写
  `ui-preferences.json`，所以磁盘上最终只会有这两个值之一。

**重建版怎么用：**

| 位置 | 改动 |
|---|---|
| `src/mechanics.ts` | `TERMINAL_RENDERERS`、`DEFAULT_TERMINAL_RENDERER='webgl'`、`TERMINAL_RENDERER_FALLBACK='dom'`、`normalizeTerminalRenderer()` |
| `src/components/Settings.tsx` | “终端渲染器”一节，两个瓷贴 WebGL / DOM，显示当前值、默认值和回退值 |
| `src/components/Terminal.tsx` | `.log-scroll` 增加 `data-renderer={renderer}` |
| `src/styles.css` | `[data-renderer='webgl']` 使用 `translateZ(0)` + `will-change: transform` 建立 GPU 合成层；`[data-renderer='dom']` 恢复普通文档流 |
| `src/App.tsx` | 读取/归一化/持久化 `terminalRenderer`，同时写到 `<html data-renderer>` |

网页版的终端是 DOM 日志，不是原版的 WebGL 字形图集，所以这里的映射是
**GPU 合成 vs 普通 DOM 渲染**，而不是重写一个 WebGL 终端；字段名、默认值、
合法值和回退规则与原生一致。

### 26.3 `updateChannel`（`+0x5a8`）

`app_get_ui_preferences` 在 `0x19da781` 构造 4 字节 `beta`：

```text
0x19da781  mov dword ptr [rax], 0x61746562   ; "beta"
```

序列化器在 `0x198b563` / `0x198b56a` 读取 `+0x5b0`（指针）和 `+0x5b8`（长度），
并在 `0x198b571` 用 `0x403494` 的 13 字节键名 `"updateChannel"` 写出该字段，
所以 `+0x5a8` 就是 `updateChannel` 的 `String`。

`normalize_ui_preferences` 从 `+0x5b0/+0x5b8` 读取该字段（`0x19e42d8`），长度
为 6 时比较 `stable` 的前四个字节（`0x19e42f2` 的 `0x62617473` = `"stab"`），
其余情况在 `0x19e4338` 写回 4 字节 `beta`。因此：

- 合法值：**`beta`**、**`stable`**（精确匹配）。
- 新配置默认：**`beta`**。
- 非法值、缺失值：**`beta`**。

**重建版怎么用：**

| 位置 | 改动 |
|---|---|
| `src/mechanics.ts` | `UPDATE_CHANNELS`、`DEFAULT_UPDATE_CHANNEL='beta'`、`normalizeUpdateChannel()` |
| `src/components/Settings.tsx` | “诊断与更新”里的“更新通道”一行，Beta / Stable 两个瓷贴 |
| `src/components/TopBar.tsx` | “帮助 → 检查更新”的提示带上当前通道，例如 `已是最新版本 · v1.1.1（Beta 通道）` |
| `src/config.ts` | `terminalRenderer` / `updateChannel` 进入个人配置的导出/导入，非法值按原生规则归一 |

网页版没有原生更新器，所以通道目前只影响“检查更新”的结果文案和持久化；它不会
下载或替换任何文件，这一点在界面文案里也写明了。

### 26.4 `filePanelRememberRatio` 是 bool

`UiPreferences::serialize` 在 `0x198b6b9` 处理 `+0x765` 时调用的是
`serialize_entryeb`（`e` = 字段名，`b` = bool），键名是 22 字节的
`filePanelRememberRatio`（`0x40350a`）。默认值 `1` 表示“记住文件面板比例”
**开启**，不是比例数值。之前的表格把它记成 `1` 没有错，但不能把它当成分割比例
来读取或写回。

### 26.5 验证

- 单元测试：`npm test` **47/47** 通过；新增两条：
  - `terminalRenderer keeps webgl and rewrites everything else to dom`
    （含 `canvas`、`WebGL`、`undefined` → `dom`）；
  - `updateChannel keeps stable and rewrites everything else to beta`
    （含 `nightly`、空串、`undefined` → `beta`）。
- 构建：`npm run build`（`tsc -b && vite build`）通过，
  产物 `dist/assets/index-CueiPa4A.js`、`index-BOt2NOg.css`。
- 浏览器验证（本地 `dist`，1280×720）：
  - 预置 `debuginssh.v3.terminalRenderer = "canvas"` 与
    `debuginssh.v3.updateChannel = "nightly"` 后加载，重新加载后渲染器显示
    **当前 dom**、更新通道显示 **当前 beta**，即两条原生归一化规则都在
    `App` 启动时生效。
  - 在“终端渲染器”里直接点击 **WebGL** 后，`<html data-renderer>` 变为
    `webgl`，`localStorage` 写入 `"webgl"`；点击 **Stable** 后更新通道显示
    `当前 stable`、`localStorage` 写入 `"stable"`。
  - 帮助 → 检查更新提示为
    `已是最新版本 · v1.1.1（Stable 通道）`，说明 `updateChannel` 也进入了
    实际交互，而不只是设置页里的一个开关。
- 序列化核对：`0x198a390` 的字段读取偏移、`0x3f3c20` 的键名、
  `0x198b6b9` 的 bool 序列化均已按上面的指令逐条核对。

### 26.6 仍然没有恢复的

- 原版 `webgl` 渲染器内部的着色器、字形图集和上下文丢失恢复逻辑没有反编译；
  网页版只复现“选择哪个渲染器”以及 DOM 回退，不复现原生 WebGL 字形管线。
- `appIcon`、`updateChannel`、`terminalRenderer` 在设置界面之外的其它读取点
  （例如窗口图标、原生更新器）没有逐一追踪；本次只覆盖了
  `app_get_ui_preferences` / `normalize_ui_preferences` / 序列化器这条主链路。

## 27. v1.2.0 修复记录（#36–#45）

| Issue | 根因 | 重建方案 | 证据 |
| --- | --- | --- | --- |
| #36 | `top` 每次重绘都追加，日志模型不是屏幕模型 | 保留 ANSI 原始行，`TerminalScreen` 重放光标定位/清屏/滚动，只显示最终画面；导出同样取最终屏幕 | `src/term.ts` `TerminalScreen`；`test/term.test.ts` 两帧重绘测试 |
| #37 | 远端 locale 非 UTF-8 时 GNU `ls` 输出 `$'\346…'` | `decodeShellEscapes()` 解码 ANSI-C 八/十六进制串及相邻引号 | `src/term.ts`；issue 原字符串测试 |
| #38 | PTY 回显与单元标题重复 | 提交后只丢弃第一条“提示符 + 命令”回显，短前缀需含 `➜ $ # > @` 等提示符标记 | `isCommandEcho`、`appendShellChunk`；单元测试 |
| #39 | Windows 无控制台进程 spawn `cmd` 新建控制台 | Rust 与本地服务统一 `CREATE_NO_WINDOW`；Node 用 `windowsHide` | `HideConsole` in `ssh.rs` / `local-service` |
| #40 | 运行中记录被当成已有结果 | 菜单只认 `done/error`，运行中显示禁用的“正在分析…”和“查看进度” | `latestDoneAi` |
| #41 | 缺少跨单元总览 | 工具栏下横向时间线，节点可展开并定位单元 | `.unit-timeline` |
| #42 | 顶栏没有 Tauri 拖动区；关闭只切换网页状态 | `data-tauri-drag-region` + `window_minimize/toggle_maximize/close`；关闭先询问最小化或退出 | `src-tauri/src/main.rs`、`App.tsx` |
| #43 | 固定 SW 缓存引用旧哈希资源；v2 存储键未迁移 | 构建时唯一缓存名、导航网络优先/404 回退、保留上一代缓存并在 controllerchange 刷新一次；`migrateLegacyStorage()` | `public/sw.js`、`vite.config.ts`、`src/storage.ts` |
| #44 | `target=_blank` 在桌面 WebView 不保证打开系统浏览器 | `openExternal()` → Tauri `open_external`；网页 `window.open` | `src/api.ts`、`TopBar.tsx` |
| #45 | 美化重新生成整份 Markdown，出现在单元下方且可能改写原文 | 提示词只排版、逐行保留；白名单清洗 HTML/样式；原文顺序校验失败则回退原文；在原文位置显示 | `src/beautify.ts`、`unit-beautified` |
| #46 | 搜索直接删掉不匹配行，没有上下文/开关 | `filterTerminalLines()` 先找命中单元，再由「仅匹配行」决定保留整个单元或只留命中行 | `src/features.ts`、`.filter-only` |
| #47 | 中文还原后列宽变短，`ls` 多列错位 | 解码后按原转义串长度补空格，保持显示列宽 | `decodeShellEscapes()`、`displayWidth()` |
| #48 | 屏幕重放把 `clear`/提示符误判成全屏程序 | `looksLikeFullScreen()` 需要备用屏幕或“已知命令 + 清屏帧”；空快照回退普通行 | `src/term.ts`、`Test 4 cases` |
| #42 | 桌面窗口仍有系统标题栏，HTML 拖动属性不生效 | `decorations:false` + `window_start_drag` 原生命令；关闭先询问最小化/退出 | `src-tauri/tauri.conf.json`、`main.rs`、`TopBar.tsx` |
| #49 | 记住密码的勾选值没有传到 `savePassword()` | 凭据提交回调接收 `remember` 并写入本机加密存储，重启后自动读取 | `src/App.tsx`、`src/secrets.ts` |

验证：`npm test` **55/55** 通过；`npm run build` 通过。Windows 弹窗、Tauri 原生拖动/关闭和 PWA 覆盖安装需要真实的 Windows/Tauri/PWA 环境，当前 Linux 沙箱只做了代码与构建层验证，发布后由 Windows/Linux CI 安装包继续覆盖。

## 28. 本次反编译：远程命令上限、网络设备输出、采样间隔与特权密码

本次用 Deep 模式重新打开 `/bin/fileterm`
（sha256 `d719a114…b32820`），按“字符串 → 引用 → 函数”的顺序读取了
`services::action_review` 和 `sessions::ssh::session` 里的四个函数。它们
都是重建版实际用到、但此前只写了近似值或没有落地的规则。

### 28.1 本次读取的函数

| 函数 | 地址 | 大小 | 用途 |
| --- | --- | --- | --- |
| `validate_remote_exec_command` | `0x2856310` | 88 条指令 | 远程命令去空白、空命令报错、64 KiB 上限 |
| `truncate_network_device_output` | `0x28566a0` | 70 条指令 | 网络设备输出只留最后 64 KiB，按 UTF-8 边界切 |
| `resource_monitoring_interval_seconds` | `0x27e2c50` | 24 条指令 | 采样间隔只接受 1/5/15/30/60 秒 |
| `validate_privileged_password` | `0x28561d0` | 83 条指令 | 特权命令密码 1–4096 字节、拒绝控制字符 |
| `truncate_characters` | `0x293c9d0` | 39 行伪代码 | 按字符数截断并追加 `" … [line truncated]"` |

### 28.2 远程命令：去空白、拒绝空串、最多 65536 字节（`0x2856310`）

`validate_remote_exec_command` 的入参是命令的 `&str`（指针 + 字节长度），
返回 `Result<String, String>`。它先用 `trim_matches(is_whitespace)` 去掉首尾
空白：

```text
0x2856326  call trim_matches(is_whitespace)
0x285632b  mov  r14, rdx          ; 去空白后的字节长度
0x285634b  test r14, r14
0x285634e  je   0x28563e7         ; 空串 -> 错误
```

空串的错误消息由两段 16 字节直接写入，共 32 字节：

```text
0x28563fc  movups xmm0, [0x402990]   ; "ust not be empty"
0x2856407  movups xmm0, [0x402980]   ; "Remote command m"
```

即 **`Remote command must not be empty`**。

长度检查在 `0x285637f`：

```text
0x285637f  cmp r14, 0x10000       ; 65536 字节
0x2856386  jbe 0x285642e          ; <= 65536 -> 接受
```

超过上限时，格式化参数 `0x3f9fc0` 是一个 u64 **64**，格式串在
`0x3c3666`（`0x3c3667` 是 27 字节的 `"Remote command exceeds the "`
前缀），拼出的完整消息是：

> **`Remote command exceeds the 64 KiB limit`**

接受路径（`0x285642e`）把**去空白后的**命令写回 `Result`，并把标签置为
`-1`（`Ok`），所以原版执行的是 trim 之后的命令，不是原始输入。

重建版规则：`validateRemoteCommand()` 用 UTF-8 字节数（不是 JS 的
`length`）比较；`65536` 字节接受，`65537` 拒绝；空串和纯空白拒绝。

### 28.3 网络设备输出：只保留最后 64 KiB（`0x28566a0`）

`truncate_network_device_output` 接收一段输出字符串，长度在 `+0x10`：

```text
0x28566ae  mov  rax, [rsi+0x10]   ; 字节长度
0x28566b2  cmp  rax, 0x10001
0x28566b8  jae  truncate           ; >= 65537 才截断
0x28566d3  lea  r12, [rax-0x10000] ; 从 len-65536 开始
0x28566de  mov  r15d, 0x10000      ; 最多 65536 字节
0x28566f0  cmp  byte [rbx+r12], 0xbf
0x28566f5  jg   found              ; 有符号比较：ASCII/首字节处停
0x28566f7  inc  r12 / dec r15      ; 0x80..0xBF 续字节跳过
```

注意 `jg` 是**有符号**跳转：`0x80..0xBF`（续字节）为负，`0x00..0x7F`
和 `0xC0..0xFF` 为正。所以它跳过的正是 UTF-8 续字节，结果从完整字符开始。
`+0x18` 的返回值字节是“已截断”标志（0 = 未截断，1 = 截断）。

重建版规则：`truncateNetworkDeviceOutput()` 用 `TextEncoder` 取最后
65536 字节，再跳过 `(byte & 0xC0) === 0x80` 的续字节；结果不会出现
`�`。Telnet 单元送到 AI 分析时使用这段文本，并在截断时提示
“网络设备输出超过 64 KiB，已只把最后 64 KiB 发给 AI”。

### 28.4 采样间隔：只接受 1/5/15/30/60 秒（`0x27e2c50`）

这是本次最重要的修正。`resource_monitoring_interval_seconds` 不是范围
钳制，而是精确集合：

```text
0x27e2c54  lea rdi, [0x1455260]      ; 33 字节的 profile 键
0x27e2c5b  mov esi, 0x21
0x27e2c60  call 读 profile
0x27e2c73  cmp byte [rcx], 2         ; 必须是数字
0x27e2c85  cmp rcx, 0x3c             ; > 60 -> 默认
0x27e2c8b  mov rdx, 0x1000000040008022
0x27e2c95  bt  rdx, rcx              ; 位图测试
0x27e2c99  jae default               ; 位为 0 -> 默认
0x27e2c9b  mov rax, rcx              ; 接受原值
```

`0x1000000040008022` 的置位下标是 **1、5、15、30、60**（已用逐位展开
核对）。默认值在函数开头 `eax = 1`，所以：

- `1, 5, 15, 30, 60` → 原样返回；
- `0, 2, 3, 10, 20, 45, 61, 120, 负数` → **1**，不是邻近档位；
- 超过 60 的检查在 `bt` 之前，`61` 也不会碰巧命中 60 位。

重建版规则：`MONITORING_INTERVAL_CHOICES = [1, 5, 15, 30, 60]`，
`normalizeMonitoringInterval()` 只接受这五个值，其余（含 `NaN`、
`Infinity`）都归一为 1。设置页的五个档位与原生集合一致，原来多出来的
2 秒和 10 秒已删除。

### 28.5 特权命令密码：1–4096 字节，拒绝控制字符（`0x28561d0`）

```text
0x28561d4  lea rax, [rdx-0x1001]
0x28561db  cmp rax, 0xffffffffffffefff
0x28561e1  ja  scan                  ; 长度 1..4096 才进入扫描
0x2856263  cmp eax, 0x20
0x2856266  jae ok                    ; 拒绝 C0（< 0x20）
0x28562e0  add eax, -0x7f
0x28562e3  cmp eax, 0x21
0x28562e6  jae ok                    ; 拒绝 0x7f..0x9f（DEL + C1）
```

长度 0 或大于 4096 都落到同一错误；错误文本在 `0x145af0c`，44 字节：

> **`Privileged command password input is invalid`**

重建版规则：`validatePrivilegedPassword()` 检查 1–4096 字节，并用
`/[\u0000-\u001f\u007f-\u009f]/` 拒绝 C0/DEL/C1。该函数作为原生规则
导出并有测试；重建版目前没有“特权命令密码”输入框，所以还没有接到某个
具体表单上，避免把 sudo 密码规则误用到 SSH 登录密码。

### 28.6 附带确认：按字符截断的后缀（`0x293c9d0`）

`truncate_characters` 用 `chars().take(n)` 截断，超出时追加 21 字节：

```text
0x14d3d2f: 20 e2 80 a6 20 5b 6c 69 6e 65 20 74 72 75 6e 63 61 74 65 64 5d
           " … [line truncated]"
```

后缀是原版的原文，但每个调用点传入的 `n` 没有在本次恢复出来，所以没有
替换重建版 `AI_PROMPT_MAX_CHARS = 60000` 的猜测值；这一点记录在
§28.8。

### 28.7 本次对构建的改动

| 文件 | 改动 |
| --- | --- |
| `src/mechanics.ts` | 新增 `MONITORING_INTERVAL_CHOICES`（1/5/15/30/60）、`normalizeMonitoringInterval` 精确集合；新增 `REMOTE_COMMAND_MAX_BYTES`、`validateRemoteCommand`、两条原文错误；新增 `truncateNetworkDeviceOutput`；新增 `validatePrivilegedPassword` |
| `src/components/Settings.tsx` | 采样间隔档位改为原生五档，五列网格，注释写明“原生只接受 1/5/15/30/60 秒” |
| `src/components/Terminal.tsx` | 提交命令前走 `validateRemoteCommand`：>64 KiB 拒绝并显示原文错误，exec 模式空串不执行；交互式 shell 仍允许空行回车；Telnet 单元送 AI 前按 64 KiB 保留尾部 |
| `bridge/server.mjs` | `/api/exec` 增加同样的 trim / 空串 / 65536 字节校验，超限返回 400 与原文错误 |
| `test/mechanics.test.ts` | 四条新测试：采样集合与位图、远程命令边界（65536 接受 / 65537 拒绝 / 中文按字节）、64 KiB UTF-8 尾部切分、密码长度与控制字符 |

### 28.8 验证与仍然没有恢复的

验证：

- `npm test` **71/71** 通过（新增 4 条）。
- `npm run build` 通过，产物 `dist/assets/index-Cd4R_JTT.js`、
  `index-CVoFfoTr.css`。
- 静态检查产物里包含 `Remote command exceeds the 64 KiB limit`、
  `Remote command must not be empty` 和五个采样档位。

仍然没有恢复的：

- `truncate_characters` 各调用点传入的字符上限（`n`）没有定位到；因此
  AI 提示词的 60000 字符上限仍是重建版的保护值，不是原生常量。
- `/api/shell/write`、本地服务的 PTY 写入没有加 64 KiB 限制：原版的
  `validate_remote_exec_command` 是给一次性远程命令（action review /
  MCP）用的，交互式 PTY 写入走的是另一条路径，本次没有读到它的上限。
- `local-service`（Rust 本地服务）的 `/api/exec` 还没有同步这条校验；
  浏览器端和 Node companion 已经拦截，重新打包本地服务后会一致。
- 网络设备 64 KiB 规则只用在 Telnet 单元的 AI 上下文；原版终端显示队列
  另有 128 KiB 上限（§25），两者不是同一条规则。


## 29. v1.2.4 的五个新报告（#50–#54）

这一节记录的是重建版自身的回归修复，不是从原二进制新恢复的常量。

### 29.1 本地终端（#50）

旧流程在 `openLocalShell` 返回成功后就假定 PTY 双向可用；如果 Shell 接受了
输入却永远不返回输出（或旧版本地服务只开了一个“看起来成功”的终端），每个
命令单元都会停在 0 行，并显示“命令已执行，没有输出”。

新流程在打开 PTY 后先写一条 `echo PTY_OK\r`，并在 4 秒内轮询
`local/shell/read`。PTY 可能把 OSC 标题序列（`ESC ] 2 ; … BEL`）和结果放在
同一行，所以比较前使用与日志相同的 `cleanShellText()`；回显行是
`echo PTY_OK`（可能带提示符前缀），只有真正的输出才是 `PTY_OK`。探测成功才
进入持续 Shell；静默或失败时关闭这个 PTY，退回逐条执行（`local_exec`），
并在终端里写明原因。命令单元在当前单元仍有输出时为“正在等待终端输出…”，
不再提前断言没有输出。

### 29.2 命令时间线（#51）

原来的横向条带包含序号和命令文字，还会出现横向滚动条。现在改为日志右侧
26px 的竖向轨道：每个命令一个 3px 细刻度，状态色区分完成 / 有错误 / 执行中，
不显示任何文字。鼠标点击、↑/↓、Home/End 选择，Enter 跳转；选中或悬停时
在轨道左侧弹出时间、命令和行数。窄屏轨道缩到 20px。

### 29.3 Windows 标题栏双击（#52）

`data-tauri-drag-region` 的原生双击只会最大化，不会还原；WebView2 还可能在
`maximize()` 后保留放大前的客户区，直到窗口再次获得焦点。现在拖拽由
`beginTitlebarDrag` 在指针移动超过 4px 后调用 `window_start_drag`，双击由
`onDoubleClick` 调用 `window_toggle_maximize`。Rust 端在切换后延迟 120ms
调用 `set_focus()`，触发窗口重新布局。浏览器里双击仍走浏览器的全屏回退。

### 29.4 AI 超时（#53）

`AiAnalysisSettings` 现在有两个独立字段：

- `analyzeTimeoutSeconds`，默认 180 秒；
- `beautifyTimeoutSeconds`，默认 300 秒。

旧配置只有一个 `timeoutSeconds` 时，两个字段都继承它；范围仍是 20–900 秒。
`analyze()` 按 `mode` 选择对应值传给 `ai_analyze`。

### 29.5 AI 最后一句（#54）

`lastSentence()` 从 Markdown 末尾向上找第一条真正的句子：跳过代码围栏、表格行、
分隔线和标题，去掉链接/强调标记，取该行最后一个句号/问号/感叹号结尾的句子，
超过 220 字符截断。分析结果面板在完成时滚到底部，并在结果下方固定显示这句
“最后一句”；短答案不重复显示。DSH 无头模式仍然一次性返回全文，所以这句在
分析完成时出现，不是逐 token 流式。

### 29.6 验证

- `npm test`：72/72 通过（新增 `lastSentence` 用例，AI 超时迁移用例）。
- `npm run build`：通过。
- 浏览器实测：本机 PTY 探测成功，`pwd` 输出 `/home/xiaoshunzhi`，`ls` 输出
  当前目录；右侧时间线出现 3 个细刻度，点击第二个弹出 `pwd` 和时间。
- 设置面板实测出现“分析超时（默认 180）”和“美化超时（默认 300）”两个数字框。
- Windows 双击最大化、真实 Tauri 窗口布局无法在 Linux 沙箱里真机验证。

## 30. 文件大小与远程路径（`0x27c5810` / `0x1a03ce0` / `0x1a03f40`）

这一节是本次反编译新增的内容：文件管理器的“大小”列和右侧远程路径的
拼接/上一级在重建版里原本是本地近似实现（1024 进制、两位小数、通用路径
函数），原程序有专门的三个函数。函数由 `native_functions_search` 按符号
定位，再用 `native_function_pseudocode` + `native_function_disassemble`
逐条读取，常量用 `native_bytes_show` 核对。

### 30.1 `format_bytes`（`0x27c5810`，459 字节，91 条指令）

单位表在 `0x1440a82`，是 5 个以 NUL 分隔的字符串：

```
0x1440a82  42 4b 42 4d 42 47 42 54 42   "B\0KB\0MB\0GB\0TB"
```

- 除数是 **1000.0**，不是 1024：`0x3f9dc0` 的 8 字节为
  `00 00 00 00 00 40 8f 40`（double 1000.0）。
- 0 是特例：`test rsi,rsi / je 0x27c5905` 直接分配 3 个字节并写入
  `word 0x2030` + `byte 0x42`，即字符串 **`0 B`**（`0x27c5924..0x27c592d`）。
- 选择单位：`cmp rsi,0x3e7`（999）；≤999 用 B。否则循环除以 1000：
  `0x27c58c1 divsd` → KB，`ucomisd xmm0,xmm1` 后仍 ≥1000 再除 → MB、
  GB，最后 `0x27c58f6` 无条件再除一次 → TB。因此最多到 TB，
  1e15 显示为 `1000 TB`，不会出现 PB。
- 小数位：`0x27c5954 ucomisd xmm0,[0x3f93e8]`，该常量为 10.0；
  随后 `setb cl`（value < 10）、`test rax,rax`（单位索引非 0）、
  `setne dl`、`and dl,cl`。所以**只有 KB 及以上且数值 <10 时保留 1 位
  小数**；B 永远是整数，≥10 的 KB/MB/GB/TB 也没有小数。
- 单位在格式化之前就已选好，所以 999 999 字节是 `1000 KB`（`{:.0}`
  把 999.999 四舍五入成 1000），不会进位成 `1.0 MB`。

| 输入（字节） | 原生输出 |
|---|---|
| 0 | `0 B` |
| 1 | `1 B` |
| 999 | `999 B` |
| 1000 | `1.0 KB` |
| 1500 | `1.5 KB` |
| 9500 | `9.5 KB` |
| 10000 | `10 KB` |
| 999999 | `1000 KB` |
| 1000000 | `1.0 MB` |
| 2500000 | `2.5 MB` |
| 1000000000 | `1.0 GB` |
| 1000000000000 | `1.0 TB` |
| 1000000000000000 | `1000 TB` |

### 30.2 `join_remote_path`（`0x1a03ce0`，254 字节，71 条指令）

用于把远程目录和文件名拼成 POSIX 路径：

1. 从 `0x1a03d0b` 开始从末尾逐个去掉 base 的 `/`（循环到
   `0x1a03d76`），child 完全不处理。
2. 如果去掉后 base 为空（base 本身就是空串或全 `/`），走
   `0x1a03d8d` 的模板，结果是 **`{base}{child}`**（不再补分隔符）；
   注意 base 为 `/` 时结果是 `/` + child。
3. 否则走 `0x1a03daa` 的模板，结果是 **`{trimmed_base}/{child}`**。
4. child 以 `/` 开头时不会被去掉，所以 `"/a" + "/b"` 得到 `"/a//b"`。
   重建版保留这个行为，不擅自规范化。

### 30.3 `parent_remote_path`（`0x1a03f40`，289 字节，88 条指令）

1. 同样先从末尾去掉 `/`（`0x1a03f50..0x1a03fbd`）。
2. 在剩下的串里找最后一个 `/`（`0x1a03fd0` 的 `memchr` 调用）。
3. 没有 `/`，或 `/` 在索引 0（`0x1a03ff2 test rdx,rdx / je`），返回
   **`/`**：`0x1a04014` 分配 1 字节并在 `0x1a04035` 写入 `0x2f`。
4. 否则返回到该 `/` 之前的部分（不含 `/`）。

| 输入 | 输出 |
|---|---|
| `/home/user/file.txt` | `/home/user` |
| `/home/user/` | `/home` |
| `/home` | `/` |
| `/` | `/` |
| `file.txt` | `/` |
| `a/b` | `a` |

### 30.4 `initial_remote_path_for_profile`（`0x1e53200`，已在使用）

本次重读确认了既有实现：先看 10 字节的 `remotePath` 字段，`trim_matches`
去掉首尾空白后非空就原样使用；否则看 `type`，`ssh` 返回 **`.`**、
`ftp` 返回 **`/`**、其它类型返回空串。重建版的
`initialRemotePath()`（`src/mechanics.ts`）和设置页说明已经按此实现，
本次不需要改动。

### 30.5 `relative_remote_path`（`0x1a045b0`，663 字节）

目录传输时计算目标相对路径：`normalized_segments` 把两边的路径拆成
规范化片段，base 必须是 target 的前缀，然后把 target 剩余的片段用 `/`
连接（`join_generic_copy`，分隔符 `/`）；base 不比 target 短、或不是前缀
时返回错误变体，而不是用 `..` 回退。重建版当前一个任务对应一个文件，
桥接层直接传完整源/目标路径，所以这个函数只记录、未接入。

### 30.6 重建版怎么用

| 位置 | 改动 |
|---|---|
| `src/mechanics.ts` | 新增 `FILE_SIZE_UNITS`、`FILE_SIZE_STEP = 1000`、`FILE_SIZE_DECIMAL_BELOW = 10`、`formatFileSize()`、`joinRemotePath()`、`parentRemotePath()` |
| `src/components/Transfer.tsx` | 大小列和传输完成后的 `size` 改用 `formatFileSize()`（目录仍显示 `—`）；右侧远程面板的“上一级”、进入目录、新建文件夹、上传目标路径改用 `parentRemotePath()` / `joinRemotePath()`；本地面板继续用能识别 Windows 盘符的 `joinPath()` / `parentPath()` |
| `test/mechanics.test.ts` | 新增约 30 条断言，覆盖 0/整数/小数/进位边界、单位上限、根目录、尾斜杠和 child 前导斜杠 |

### 30.7 验证

- `npm test`：通过（新增文件大小与远程路径用例）。
- `npm run build`：通过。
- 原生证据：`format_bytes` 的 91 条反汇编和 3 个数据常量；
  `join_remote_path` 的 71 条、`parent_remote_path` 的 88 条反汇编。
- 没有运行原程序；函数行为全部来自静态读取。
