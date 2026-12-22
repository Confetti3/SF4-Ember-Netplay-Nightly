# The stream host panel's Set up OBS (stream-host/EmberStreamHostObs.ps1):
# the websocket password answer, the files it reads, the requests it plans,
# and two runs against a fake obs-websocket 5 server on this PC.
# test-stream-host.ps1 runs it with a folder of its own.
param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'stream-host\EmberStreamHostObs.ps1')
function Check([bool]$ok, [string]$case) { if (-not $ok) { throw "Set up OBS: $case" } }
function Throws([scriptblock]$block, [string]$text, [string]$case) {
    try { & $block } catch { Check ($_.Exception.Message -like "*$text*") "$case (said: $($_.Exception.Message))"; return }
    throw "Set up OBS: $case did not fail"
}
function Write-Json([string]$name, $value) { $path = Join-Path $Work $name; $value | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $path -Encoding UTF8; $path }

# The example in the obs-websocket 5 protocol document (Creating an authentication string).
Check ((Get-ObsAuth 'supersecretpassword' 'lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=' '+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=') -eq '1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=') 'auth string of the protocol document'

# OBS's websocket settings.
Throws { Read-ObsWebsocketConfig (Join-Path $Work 'none.json') } 'no websocket settings' 'no OBS settings'
$off = Write-Json 'off.json' @{ server_enabled = $false; server_port = 4455; auth_required = $true; server_password = 'x' }
Throws { Read-ObsWebsocketConfig $off } 'websocket is off' 'websocket off'
$on = Read-ObsWebsocketConfig (Write-Json 'on.json' @{ server_enabled = $true; server_port = 4460; auth_required = $true; server_password = 'pw' })
Check ($on.port -eq 4460 -and $on.password -eq 'pw') 'port and password read'
$open = Read-ObsWebsocketConfig (Write-Json 'open.json' @{ server_enabled = $true; server_port = 4455; auth_required = $false; server_password = 'pw' })
Check ($open.password -eq '') 'no password when OBS asks for none'

# The link Ember writes, as platform/ObsLinkFile.cxx does.
Throws { Read-ObsLinkFile (Join-Path $Work 'none.json') } 'no overlay link' 'no link file'
Throws { Read-ObsLinkFile (Write-Json 'queue.json' @{ event = 'larps'; overlay = 'https://brackets.example/overlay/larps/queue?stream=2'; table = 2 }) } 'no scoreboard link' 'a link that is not the scoreboard'
$linkPath = Write-Json 'obs-link.json' @{ event = 'larps'; overlay = 'https://brackets.example/overlay/larps/scoreboard?stream=2'; table = 2 }
$link = Read-ObsLinkFile $linkPath
Check ($link.table -eq 2 -and $link.urls.queue -eq 'https://brackets.example/overlay/larps/queue?stream=2') 'each page beside the scoreboard, same table'
Check ($link.urls.scoreboard -eq 'https://brackets.example/overlay/larps/scoreboard?stream=2&scenes=1&live_scene=Game&break_scene=Intermission&end_scene=Podium') 'the scoreboard switches the scenes'
$bare = Read-ObsLinkFile (Write-Json 'bare.json' @{ event = 'larps'; overlay = 'https://brackets.example/overlay/larps/scoreboard'; table = 1 })
Check ($bare.urls.scoreboard -like 'https://brackets.example/overlay/larps/scoreboard?scenes=1&*' -and $bare.urls.podium -eq 'https://brackets.example/overlay/larps/podium') 'a link without a query'

# The plan, from what OBS holds.
function Steps($plan, [string]$type) { , @($plan.steps | Where-Object { $_.type -eq $type }) }
$empty = New-ObsPlan @('Scene') @{} @{} $link.urls
Check ((Steps $empty 'CreateScene').Count -eq 3 -and (Steps $empty 'CreateInput').Count -eq 6 -and (Steps $empty 'CreateSceneItem').Count -eq 1 -and $empty.steps.Count -eq 10) 'empty OBS: 3 scenes, 6 sources, Up next also in Intermission'
Check ($empty.steps[0].data.sceneName -eq 'Game' -and $empty.steps[3].type -eq 'CreateInput') 'scenes made before their sources'
$board = (Steps $empty 'CreateInput')[0].data
Check ($board.inputKind -eq 'browser_source' -and $board.inputSettings.width -eq 1920 -and $board.inputSettings.height -eq 1080 -and $board.inputSettings.webpage_control_level -eq 4) 'scoreboard 1920x1080 with advanced access'
Check (-not (Steps $empty 'CreateInput')[1].data.inputSettings.Contains('webpage_control_level')) 'only the scoreboard gets advanced access'
function Right([string]$kind) { [pscustomobject](Get-ObsSourceSettings ($ObsSources | Where-Object { $_.kind -eq $kind }) $link.urls) }
$partialInputs = @{ 'Ember scoreboard' = @{ kind = 'browser_source'; settings = (Right 'scoreboard') }
    'Ember ticker' = @{ kind = 'browser_source'; settings = [pscustomobject]@{ url = 'https://old.example/ticker'; width = 1920; height = 1080 } }
    'Ember bracket' = @{ kind = 'text_gdiplus'; settings = $null } }
$partial = New-ObsPlan @('Scene', 'Game') $partialInputs @{ Game = @('Game Capture', 'Ember scoreboard') } $link.urls
Check ((Steps $partial 'CreateScene').Count -eq 2 -and (Steps $partial 'SetInputSettings').Count -eq 1 -and (Steps $partial 'SetInputSettings')[0].data.inputName -eq 'Ember ticker') 'partial: two scenes made, the old ticker updated'
Check ((Steps $partial 'CreateInput').Count -eq 3 -and -not ($partial.steps | Where-Object { $_.data.inputName -eq 'Ember bracket' -or $_.data.sourceName -eq 'Ember bracket' })) 'partial: a source of another kind under an Ember name is left alone'
Check (@((Steps $partial 'CreateSceneItem') | Where-Object { $_.data.sourceName -eq 'Ember ticker' -and $_.data.sceneName -eq 'Game' }).Count -eq 1) 'partial: the ticker put in Game, where it was missing'
Check ($partial.notes -contains 'Ember scoreboard already right') 'partial: the scoreboard already right'
$allInputs = @{}; $allItems = @{ Game = @(); Intermission = @(); Podium = @() }
foreach ($source in $ObsSources) {
    $allInputs[$source.name] = @{ kind = 'browser_source'; settings = (Right $source.kind) }
    foreach ($scene in $source.scenes) { $allItems[$scene] += $source.name }
}
$all = New-ObsPlan @('Scene', 'Game', 'Intermission', 'Podium') $allInputs $allItems $link.urls
Check ($all.steps.Count -eq 0 -and $all.notes.Count -eq 6) 'all there: nothing to do'

# ---- a fake obs-websocket 5 server ----
# It keeps scenes, inputs and scene items as OBS would, answers the requests
# the setup sends, and closes with 4009 on a wrong password.
$fake = {
    param($listener, $password, $obs, $log)
    function Send($socket, $value) {
        $bytes = [Text.Encoding]::UTF8.GetBytes(($value | ConvertTo-Json -Depth 10 -Compress))
        [void]$socket.SendAsync((New-Object 'ArraySegment[byte]' (, $bytes)), 'Text', $true, [Threading.CancellationToken]::None).Wait(5000)
    }
    function Receive($socket) {
        $buffer = New-Object byte[] 65536; $text = New-Object IO.MemoryStream
        do {
            $got = $socket.ReceiveAsync((New-Object 'ArraySegment[byte]' (, $buffer)), [Threading.CancellationToken]::None).Result
            if ($got.MessageType -eq 'Close') { return $null }
            $text.Write($buffer, 0, $got.Count)
        } while (-not $got.EndOfMessage)
        [Text.Encoding]::UTF8.GetString($text.ToArray()) | ConvertFrom-Json
    }
    function Hash([string]$text) { $sha = [Security.Cryptography.SHA256]::Create(); [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))) }
    function Answer($request) {
        $d = $request.requestData; $ok = $true; $data = $null
        switch ($request.requestType) {
            'GetSceneList' { $data = @{ scenes = @($obs.scenes | ForEach-Object { @{ sceneName = $_ } }) } }
            'GetInputList' { $data = @{ inputs = @($obs.inputs.Keys | ForEach-Object { @{ inputName = $_; inputKind = $obs.inputs[$_].kind; unversionedInputKind = $obs.inputs[$_].kind } }) } }
            'GetInputSettings' { $ok = $obs.inputs.Contains($d.inputName); if ($ok) { $data = @{ inputSettings = $obs.inputs[$d.inputName].settings } } }
            'GetSceneItemList' { $ok = $obs.scenes -contains $d.sceneName; if ($ok) { $data = @{ sceneItems = @($obs.items[$d.sceneName] | ForEach-Object { @{ sourceName = $_ } }) } } }
            'CreateScene' { $ok = $obs.scenes -notcontains $d.sceneName; if ($ok) { $obs.scenes.Add($d.sceneName); $obs.items[$d.sceneName] = New-Object Collections.Generic.List[string] } }
            'CreateInput' {
                $ok = -not $obs.inputs.Contains($d.inputName) -and $obs.scenes -contains $d.sceneName
                if ($ok) { $obs.inputs[$d.inputName] = @{ kind = $d.inputKind; settings = $d.inputSettings }; $obs.items[$d.sceneName].Add($d.inputName) }
            }
            'SetInputSettings' {
                $ok = $obs.inputs.Contains($d.inputName)
                if ($ok) { $have = $obs.inputs[$d.inputName].settings; foreach ($p in $d.inputSettings.psobject.Properties) { $have | Add-Member -Force NoteProperty $p.Name $p.Value } }
            }
            'CreateSceneItem' { $ok = $obs.scenes -contains $d.sceneName -and $obs.inputs.Contains($d.sourceName); if ($ok) { $obs.items[$d.sceneName].Add($d.sourceName) } }
            default { $ok = $false }
        }
        $log.Add($request.requestType)
        @{ op = 7; d = @{ requestType = $request.requestType; requestId = $request.requestId; requestStatus = @{ result = $ok; code = $(if ($ok) { 100 } else { 600 }); comment = $(if ($ok) { $null } else { 'refused by the fake' }) }; responseData = $data } }
    }
    while ($listener.IsListening) {
        try { $context = $listener.GetContext() } catch { break }
        try {
            $socket = $context.AcceptWebSocketAsync([NullString]::Value).Result.WebSocket
            $salt = 'c2FsdA=='; $challenge = 'Y2hhbGxlbmdl'
            Send $socket @{ op = 0; d = @{ obsWebSocketVersion = '5.5.0'; rpcVersion = 1; authentication = @{ salt = $salt; challenge = $challenge } } }
            $identify = Receive $socket
            if ($identify.d.authentication -ne (Hash ((Hash ($password + $salt)) + $challenge))) {
                $log.Add('refused'); [void]$socket.CloseAsync([Enum]::ToObject([Net.WebSockets.WebSocketCloseStatus], 4009), 'Authentication failed.', [Threading.CancellationToken]::None).Wait(5000); continue
            }
            Send $socket @{ op = 2; d = @{ negotiatedRpcVersion = 1 } }
            while ($socket.State -eq 'Open') {
                $message = Receive $socket
                if (-not $message) { [void]$socket.CloseOutputAsync('NormalClosure', '', [Threading.CancellationToken]::None).Wait(5000); break }
                if ($message.op -eq 6) { Send $socket (Answer $message.d) }
            }
        } catch { $log.Add("error: $($_.Exception.Message)") }
    }
}

$probe = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $probe.Start(); $port = $probe.LocalEndpoint.Port; $probe.Stop()
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
$obs = [hashtable]::Synchronized(@{ scenes = New-Object Collections.Generic.List[string]; inputs = [ordered]@{}; items = @{} })
$obs.scenes.Add('Scene'); $obs.items['Scene'] = New-Object Collections.Generic.List[string]; $obs.items['Scene'].Add('Webcam')
$log = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList))
$runner = [PowerShell]::Create()
[void]$runner.AddScript($fake).AddArgument($listener).AddArgument('secret').AddArgument($obs).AddArgument($log)
$running = $runner.BeginInvoke()
try {
    $config = Write-Json 'obs-config.json' @{ server_enabled = $true; server_port = $port; auth_required = $true; server_password = 'secret' }
    Throws { Invoke-ObsSetup $linkPath $config 'localhost' } 'OBS is not running' 'OBS not running'

    $first = Invoke-ObsSetup $linkPath $config 'localhost' -Running
    Check ($first.failed -eq 0 -and $first.changes -eq 10) "first run: 10 changes, none failed ($($first.lines -join '; ') | $($log -join ','))"
    Check (($obs.scenes -join ',') -eq 'Scene,Game,Intermission,Podium') 'the three scenes made beside the streamer''s'
    Check (($obs.items['Scene'] -join ',') -eq 'Webcam') 'the streamer''s scene untouched'
    Check (($obs.items['Game'] -join ',') -eq 'Ember scoreboard,Ember ticker,Ember queue') 'Game holds the scoreboard, ticker and Up next'
    Check (($obs.items['Intermission'] -join ',') -eq 'Ember queue,Ember bracket,Ember standings') 'Intermission holds Up next and the tables'
    Check (($obs.items['Podium'] -join ',') -eq 'Ember podium') 'Podium holds the podium'
    Check ($obs.inputs['Ember queue'].settings.url -eq 'https://brackets.example/overlay/larps/queue?stream=2') 'the queue''s link'

    $log.Clear()
    $second = Invoke-ObsSetup $linkPath $config 'localhost' -Running
    Check ($second.failed -eq 0 -and $second.changes -eq 0) "second run: nothing to do ($($second.lines -join '; '))"
    Check (-not ($log | Where-Object { $_ -like 'Create*' -or $_ -like 'Set*' })) "second run sent no changes ($($log -join ','))"
    Check ($obs.inputs.Count -eq 6 -and ($obs.items['Game'] -join ',') -eq 'Ember scoreboard,Ember ticker,Ember queue') 'nothing duplicated'

    # A new table moves every link, and nothing else.
    $moved = Write-Json 'moved.json' @{ event = 'larps'; overlay = 'https://brackets.example/overlay/larps/scoreboard?stream=3'; table = 3 }
    $log.Clear()
    $third = Invoke-ObsSetup $moved $config 'localhost' -Running
    Check ($third.changes -eq 6 -and @($log | Where-Object { $_ -eq 'SetInputSettings' }).Count -eq 6 -and -not ($log | Where-Object { $_ -like 'Create*' })) "new table: six updates ($($log -join ','))"

    $wrong = Write-Json 'wrong.json' @{ server_enabled = $true; server_port = $port; auth_required = $true; server_password = 'other' }
    Throws { Invoke-ObsSetup $linkPath $wrong 'localhost' -Running } 'refused the password' 'wrong password'
    $free = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $free.Start(); $nobody = $free.LocalEndpoint.Port; $free.Stop()
    $closed = Write-Json 'closed.json' @{ server_enabled = $true; server_port = $nobody; auth_required = $false }
    Throws { Invoke-ObsSetup $linkPath $closed '127.0.0.1' -Running } 'does not answer' 'nothing on the port'
    Check (-not ($log | Where-Object { $_ -like 'error:*' })) "the fake had no errors ($($log -join ','))"
} finally {
    $listener.Stop(); $listener.Close()
    [void]$running.AsyncWaitHandle.WaitOne(5000); $runner.Dispose()
}
Write-Output 'Set up OBS tests passed.'
