# Ember Stream Host: Set up OBS. Puts Ember's overlays into OBS through
# obs-websocket 5 on this PC, with nothing typed: the overlay link comes from
# obs-link.json, which Ember writes beside this file for the table it streams
# (platform/ObsLinkFile.cxx), the port and password from OBS's own websocket
# settings. It makes the director's scenes Game, Intermission and Podium when
# missing and the "Ember <kind>" browser sources, found by name: a source there
# is updated, never duplicated or deleted, and no other scene is touched. The
# site's Add to OBS (server/bracket-site) does the same with the same names:
# scripts/obs-layout.json holds the layout both follow, and both tests check
# it. The site leaves out a kind its event does not use (standings in an
# elimination event); this file always adds all six.
# EmberStreamHost.ps1 loads this file; it only defines functions. Windows
# PowerShell 5.1.

# The director switches to these scenes (desk-stream.ts STREAM_SCENES).
$ObsScenes = @('Game', 'Intermission', 'Podium')
# Each overlay page as a browser source, and the Ember scenes it goes in.
$ObsSources = @(
    @{ name = 'Ember scoreboard'; kind = 'scoreboard'; scenes = @('Game') }
    @{ name = 'Ember ticker'; kind = 'ticker'; scenes = @('Game') }
    @{ name = 'Ember queue'; kind = 'queue'; scenes = @('Game', 'Intermission') }
    @{ name = 'Ember bracket'; kind = 'bracket'; scenes = @('Intermission') }
    @{ name = 'Ember standings'; kind = 'standings'; scenes = @('Intermission') }
    @{ name = 'Ember podium'; kind = 'podium'; scenes = @('Podium') }
)
# The scoreboard's "Advanced access to OBS" (obs-browser's control level 4),
# which lets it switch the scenes.
$ObsAdvancedAccess = 4

# The obs-websocket 5 answer to a Hello's challenge:
# base64(sha256(base64(sha256(password + salt)) + challenge)).
function Get-ObsAuth([string]$password, [string]$salt, [string]$challenge) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $secret = [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($password + $salt)))
        [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($secret + $challenge)))
    } finally { $sha.Dispose() }
}

# OBS's own websocket settings (Tools, WebSocket Server Settings), from the
# OBS settings folder `folder` (%APPDATA%\obs-studio): obs-websocket 5.3 and
# later (OBS 30) keep them in plugin_config\obs-websocket\config.json, 5.0 to
# 5.2 (OBS 28 and 29) in the [OBSWebSocket] section of global.ini. Throws a
# message for the panel when there are none or the server is off.
function Read-ObsWebsocketConfig([string]$folder) {
    $json = Join-Path $folder 'plugin_config\obs-websocket\config.json'
    $ini = Join-Path $folder 'global.ini'
    if (Test-Path -LiteralPath $json) {
        $config = Get-Content -LiteralPath $json -Raw -Encoding UTF8 | ConvertFrom-Json
        $enabled = [bool]$config.server_enabled; $port = $config.server_port
        $auth = [bool]$config.auth_required; $password = [string]$config.server_password
    } else {
        $section = @{}
        if (Test-Path -LiteralPath $ini) {
            $inside = $false
            foreach ($line in Get-Content -LiteralPath $ini -Encoding UTF8) {
                if ($line -match '^\s*\[(.+)\]\s*$') { $inside = $Matches[1] -eq 'OBSWebSocket' }
                elseif ($inside -and $line -match '^\s*([^=]+?)\s*=(.*)$') { $section[$Matches[1]] = $Matches[2] }
            }
        }
        if (-not $section.Count) { throw 'OBS has no websocket settings on this PC (OBS 28 or later needed)' }
        $enabled = $section['ServerEnabled'] -eq 'true'; $port = $section['ServerPort']
        $auth = $section['AuthRequired'] -eq 'true'; $password = [string]$section['ServerPassword']
    }
    if (-not $enabled) { throw 'the OBS websocket is off: in OBS, Tools, WebSocket Server Settings, tick Enable WebSocket server' }
    @{ port = $(if ($port) { [int]$port } else { 4455 }); password = $(if ($auth) { $password } else { '' }) }
}

# The overlay links for each source from the file Ember writes. Ember's link
# is the table's scoreboard; the other pages are beside it with the same
# query (?stream=N). The scoreboard also switches the director's scenes.
function Read-ObsLinkFile([string]$path) {
    if (-not (Test-Path -LiteralPath $path)) { throw 'no overlay link yet: open the tournament hub in Ember on this PC while you stream a table' }
    $link = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$link.overlay -notmatch '^(https?://[^?#\s]+/)scoreboard(\?[^#\s]*)?$') { throw 'the overlay link file holds no scoreboard link' }
    $base = $Matches[1]; $query = [string]$Matches[2]
    $urls = @{}
    foreach ($source in $ObsSources) { $urls[$source.kind] = $base + $source.kind + $query }
    $urls['scoreboard'] += $(if ($query) { '&' } else { '?' }) + 'scenes=1&live_scene=Game&break_scene=Intermission&end_scene=Podium'
    $at = if ($link.psobject.Properties['at']) { [long]$link.at } else { 0 }
    @{ table = [int]$link.table; event = [string]$link.event; at = $at; urls = $urls }
}

# How long ago Ember wrote the link (`at` and `now` in Unix seconds). Ember
# writes it once each run and when the table changes, so a link older than six
# hours is likely from an earlier event: `old` says to check it.
function Get-ObsLinkAge([long]$at, [long]$now) {
    if ($at -le 0) { return @{ text = 'at an unknown time'; old = $true } }
    $seconds = [math]::Max(0, $now - $at)
    $text = if ($seconds -lt 120) { 'just now' }
        elseif ($seconds -lt 7200) { "$([math]::Floor($seconds / 60)) min ago" }
        elseif ($seconds -lt 172800) { "$([math]::Floor($seconds / 3600)) h ago" }
        else { "$([math]::Floor($seconds / 86400)) days ago" }
    @{ text = $text; old = $seconds -gt 6 * 3600 }
}

# The settings each source should have.
function Get-ObsSourceSettings($source, $urls) {
    $settings = [ordered]@{ url = $urls[$source.kind]; width = 1920; height = 1080; fps = 30 }
    if ($source.kind -eq 'scoreboard') { $settings.webpage_control_level = $ObsAdvancedAccess }
    $settings
}

# Whether a source's settings already hold `wanted`. OBS leaves defaults out
# of what it reports: fps 30 is the browser source's own.
function Test-ObsSettings($have, $wanted) {
    foreach ($key in $wanted.Keys) {
        $value = if ($have -and $have.psobject.Properties[$key]) { $have.$key } elseif ($key -eq 'fps') { 30 } else { $null }
        if ([string]$value -ne [string]$wanted[$key]) { return $false }
    }
    $true
}

# The requests that bring OBS to the setup, from what OBS holds now:
# `scenes` its scene names, `inputs` name -> @{ kind; settings } for the
# Ember names that exist, `items` Ember scene -> the source names in it.
# Each step is @{ type; data; verb (add or update); what }; `notes` say
# what was already right or left alone.
function New-ObsPlan([string[]]$scenes, [hashtable]$inputs, [hashtable]$items, [hashtable]$urls) {
    $steps = New-Object Collections.Generic.List[object]
    $notes = New-Object Collections.Generic.List[string]
    foreach ($scene in $ObsScenes) {
        if ($scenes -notcontains $scene) { $steps.Add(@{ type = 'CreateScene'; data = @{ sceneName = $scene }; verb = 'add'; what = "scene $scene" }) }
    }
    foreach ($source in $ObsSources) {
        $settings = Get-ObsSourceSettings $source $urls
        $found = $inputs[$source.name]
        $placed = @()
        if (-not $found) {
            $first = $source.scenes[0]
            $steps.Add(@{ type = 'CreateInput'; data = @{ sceneName = $first; inputName = $source.name; inputKind = 'browser_source'; inputSettings = $settings; sceneItemEnabled = $true }; verb = 'add'; what = "$($source.name) to $first" })
            $placed = @($first)
        } elseif ($found.kind -ne 'browser_source') {
            $notes.Add("$($source.name) is not a browser source; left alone (rename it and run again)"); continue
        } elseif (Test-ObsSettings $found.settings $settings) {
            $notes.Add("$($source.name) already right")
        } else {
            $steps.Add(@{ type = 'SetInputSettings'; data = @{ inputName = $source.name; inputSettings = $settings; overlay = $true }; verb = 'update'; what = $source.name })
        }
        # Each Ember scene that lacks the source gets it, the streamer's own never.
        foreach ($scene in $source.scenes) {
            if ($placed -contains $scene) { continue }
            if ($items[$scene] -and @($items[$scene]) -contains $source.name) { continue }
            $steps.Add(@{ type = 'CreateSceneItem'; data = @{ sceneName = $scene; sourceName = $source.name; sceneItemEnabled = $true }; verb = 'add'; what = "$($source.name) to $scene" })
        }
    }
    @{ steps = $steps.ToArray(); notes = $notes.ToArray() }
}

# ---- obs-websocket 5 over System.Net.WebSockets.ClientWebSocket ----
function Send-ObsMessage($obs, [int]$op, $data) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((@{ op = $op; d = $data } | ConvertTo-Json -Depth 10 -Compress))
    $segment = New-Object 'ArraySegment[byte]' (, $bytes)
    if (-not $obs.socket.SendAsync($segment, 'Text', $true, [Threading.CancellationToken]::None).Wait($obs.timeout)) { throw 'OBS did not take a message in time' }
}

function Receive-ObsMessage($obs) {
    $buffer = New-Object byte[] 65536
    $text = New-Object IO.MemoryStream
    do {
        $task = $obs.socket.ReceiveAsync((New-Object 'ArraySegment[byte]' (, $buffer)), [Threading.CancellationToken]::None)
        if (-not $task.Wait($obs.timeout)) { throw 'OBS did not answer in time' }
        if ($task.Result.MessageType -eq 'Close') {
            # 4009: the password did not match.
            if ([int]$obs.socket.CloseStatus -eq 4009) { throw 'OBS refused the password in its websocket settings: open Tools, WebSocket Server Settings in OBS, press OK, and try again' }
            throw "OBS closed the connection ($($obs.socket.CloseStatus) $($obs.socket.CloseStatusDescription))"
        }
        $text.Write($buffer, 0, $task.Result.Count)
    } while (-not $task.Result.EndOfMessage)
    [Text.Encoding]::UTF8.GetString($text.ToArray()) | ConvertFrom-Json
}

# Connects and identifies; returns the connection for Invoke-ObsRequest.
function Connect-Obs([string]$server, [int]$port, [string]$password, [int]$timeout = 5000) {
    $obs = @{ socket = New-Object Net.WebSockets.ClientWebSocket; next = 0; timeout = $timeout }
    $connect = $obs.socket.ConnectAsync([Uri]"ws://${server}:$port", [Threading.CancellationToken]::None)
    $connected = $false
    try { $connected = $connect.Wait($timeout) } catch {}
    if (-not $connected -or $obs.socket.State -ne 'Open') {
        $obs.socket.Dispose()
        throw "OBS does not answer on port ${port}: in OBS, Tools, WebSocket Server Settings, tick Enable WebSocket server. If OBS opened in safe mode, its WebSocket is off: restart OBS normally."
    }
    try {
        $hello = Receive-ObsMessage $obs
        $identify = @{ rpcVersion = 1; eventSubscriptions = 0 }
        if ($hello.d.authentication) { $identify.authentication = Get-ObsAuth $password $hello.d.authentication.salt $hello.d.authentication.challenge }
        Send-ObsMessage $obs 1 $identify
        $identified = Receive-ObsMessage $obs
        if ($identified.op -ne 2) { throw 'OBS did not accept the connection' }
    } catch { Close-Obs $obs; throw }
    $obs
}

# Sends one request; returns @{ ok; comment; data }.
function Invoke-ObsRequest($obs, [string]$type, $data = @{}) {
    $id = [string](++$obs.next)
    Send-ObsMessage $obs 6 @{ requestType = $type; requestId = $id; requestData = $data }
    do { $answer = Receive-ObsMessage $obs } while ($answer.op -ne 7 -or $answer.d.requestId -ne $id)
    @{ ok = [bool]$answer.d.requestStatus.result; comment = [string]$answer.d.requestStatus.comment; data = $answer.d.responseData }
}

function Close-Obs($obs) {
    try { [void]$obs.socket.CloseAsync('NormalClosure', '', [Threading.CancellationToken]::None).Wait(2000) } catch {}
    $obs.socket.Dispose()
}

function Test-ObsRunning { [bool](Get-Process -Name obs64, obs32, obs -ErrorAction SilentlyContinue) }

# Sets OBS up; returns the lines to show. Throws a plain message when OBS is
# not running, its websocket is off or refuses, or there is no link file.
function Invoke-ObsSetup([string]$linkPath, [string]$obsFolder, [string]$server = '127.0.0.1', [switch]$Running, [long]$Now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) {
    $link = Read-ObsLinkFile $linkPath
    $age = Get-ObsLinkAge $link.at $Now
    if (-not $Running) { throw 'OBS is not running: start OBS, then press Set up OBS' }
    $config = Read-ObsWebsocketConfig $obsFolder
    $obs = Connect-Obs $server $config.port $config.password
    try {
        $scenes = @((Invoke-ObsRequest $obs 'GetSceneList').data.scenes | ForEach-Object { $_.sceneName })
        $inputs = @{}
        $names = @($ObsSources | ForEach-Object { $_.name })
        foreach ($entry in @((Invoke-ObsRequest $obs 'GetInputList').data.inputs)) {
            if ($names -notcontains $entry.inputName) { continue }
            $kind = if ($entry.unversionedInputKind) { $entry.unversionedInputKind } else { $entry.inputKind }
            $settings = if ($kind -eq 'browser_source') { (Invoke-ObsRequest $obs 'GetInputSettings' @{ inputName = $entry.inputName }).data.inputSettings }
            $inputs[$entry.inputName] = @{ kind = $kind; settings = $settings }
        }
        $items = @{}
        foreach ($scene in $ObsScenes) {
            if ($scenes -contains $scene) { $items[$scene] = @((Invoke-ObsRequest $obs 'GetSceneItemList' @{ sceneName = $scene }).data.sceneItems | ForEach-Object { $_.sourceName }) }
        }
        $plan = New-ObsPlan $scenes $inputs $items $link.urls
        $lines = New-Object Collections.Generic.List[string]
        $failed = 0
        foreach ($step in $plan.steps) {
            $answer = Invoke-ObsRequest $obs $step.type $step.data
            if ($answer.ok) { $lines.Add("$(@{ add = 'added'; update = 'updated' }[$step.verb]) $($step.what)") }
            else { $failed++; $lines.Add("could not $($step.verb) $($step.what): $($answer.comment)") }
        }
        foreach ($note in $plan.notes) { $lines.Add($note) }
        $what = "$($link.event), table $($link.table)"
        $lines.Add($(if ($failed) { "OBS set up for $what with $failed failed" } else { "OBS set up for ${what}: add a Game Capture of SSFIV.exe to Game yourself" }))
        $lines.Add($(if ($age.old) { "Ember wrote this link $($age.text): if this is a new event, open its hub in Ember and press Set up OBS again" } else { "Ember wrote this link $($age.text)" }))
        @{ lines = $lines; failed = $failed; changes = $plan.steps.Count; what = $what; age = $age }
    } finally { Close-Obs $obs }
}
