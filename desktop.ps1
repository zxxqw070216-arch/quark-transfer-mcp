param([switch]$SmokeTest, [switch]$CheckConnection)

$ErrorActionPreference = 'Stop'
$script:cliPath = Join-Path (Join-Path $PSScriptRoot 'mcp') 'send.cjs'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object Windows.Forms.Form
$form.Text = '夸克互传'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = [Drawing.Size]::new(620, 445)
$form.MinimumSize = [Drawing.Size]::new(636, 484)
$form.Font = [Drawing.Font]::new('Microsoft YaHei UI', 10)
$form.BackColor = [Drawing.Color]::White
$form.AutoScaleMode = 'Dpi'

function Add-Label($text, $left, $top, $width, $height) {
    $label = New-Object Windows.Forms.Label
    $label.Text = $text
    $label.SetBounds($left, $top, $width, $height)
    $form.Controls.Add($label)
    $label
}
function Add-Button($text, $left, $top, $width) {
    $button = New-Object Windows.Forms.Button
    $button.Text = $text
    $button.SetBounds($left, $top, $width, 36)
    $button.Anchor = 'Left, Bottom'
    $form.Controls.Add($button)
    $button
}

$heading = Add-Label '夸克互传' 22 18 560 32
$heading.Font = [Drawing.Font]::new('Microsoft YaHei UI', [single]18, [Drawing.FontStyle]::Bold)
$null = Add-Label '网盘「手机电脑互传文件」里有两个收发文件夹。' 24 61 575 24
$null = Add-Label '电脑发到「电脑文件」，手机发到「手机文件」。' 24 88 575 24

$files = New-Object Windows.Forms.ListBox
$files.SetBounds(24, 123, 572, 160)
$files.Anchor = 'Top, Bottom, Left, Right'
$files.IntegralHeight = $false
$files.HorizontalScrollbar = $true
$files.AllowDrop = $true
$form.Controls.Add($files)

$choose = Add-Button '选文件' 24 296 90
$clear = Add-Button '清空' 122 296 76
$login = Add-Button '授权夸克' 206 296 104
$open = Add-Button '打开网盘' 318 296 104
$send = Add-Button '发送到网盘' 450 296 146
$send.Anchor = 'Right, Bottom'
$send.BackColor = [Drawing.Color]::FromArgb(33, 92, 204)
$send.ForeColor = [Drawing.Color]::White
$send.FlatStyle = 'Flat'
$send.Enabled = $false
$progress = New-Object Windows.Forms.ProgressBar
$progress.SetBounds(24, 347, 572, 7)
$progress.Anchor = 'Left, Right, Bottom'
$form.Controls.Add($progress)
$status = Add-Label '首次使用点「授权夸克」。可以选文件或将文件拖到列表。' 24 366 572 66
$status.Anchor = 'Left, Right, Bottom'

$script:job = $null
$script:nextLine = $null
$script:lastResult = $null
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 100

function Add-Files($paths) {
    if ($script:job) { return }
    foreach ($file in $paths) {
        if ([IO.File]::Exists($file) -and -not $files.Items.Contains($file)) {
            [void]$files.Items.Add($file)
        }
    }
    $send.Enabled = $files.Items.Count -gt 0
    $status.Text = "已选 $($files.Items.Count) 个文件。"
}

function Start-Transfer([string]$action, [string[]]$paths) {
    if ($script:job) { return }
    try {
        $nodePath = Join-Path $env:ProgramFiles 'nodejs\node.exe'
        if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
            $nodePath = Get-Command node.exe -CommandType Application -All -ErrorAction Stop |
                Select-Object -First 1 -ExpandProperty Path
        }
        $psi = [Diagnostics.ProcessStartInfo]::new()
        $psi.FileName = $nodePath
        $argsList = @($script:cliPath, $action)
        if ($paths) { $argsList += $paths }
        $psi.Arguments = ($argsList | ForEach-Object { '"' + $_ + '"' }) -join ' '
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
        $process = [Diagnostics.Process]::Start($psi)
        $script:job = $process
        $script:stdErr = $process.StandardError.ReadToEndAsync()
        $script:nextLine = $process.StandardOutput.ReadLineAsync()
    } catch {
        $status.Text = "无法启动传输。$($_.Exception.Message)"
        return
    }
    $script:lastResult = $null
    $choose.Enabled = $clear.Enabled = $login.Enabled = $send.Enabled = $false
    $progress.Value = 0
    $status.Text = '正在连接夸克网盘…'
    $timer.Start()
}

$timer.Add_Tick({
    while ($script:nextLine -and $script:nextLine.IsCompleted) {
        $line = $script:nextLine.GetAwaiter().GetResult()
        if ($null -eq $line) { $script:nextLine = $null; break }
        $script:nextLine = $script:job.StandardOutput.ReadLineAsync()
        try { $event = ConvertFrom-Json -InputObject $line -ErrorAction Stop } catch { continue }
        switch ($event.type) {
            'status' { $status.Text = $event.message; $progress.Value = 0 }
            'progress' { $progress.Value = [Math]::Max(0, [Math]::Min(100, [int]$event.percent)) }
            'result' { $script:lastResult = $event }
        }
    }
    if ($script:nextLine -or -not $script:job.HasExited) { return }
    $timer.Stop()
    $exitCode = $script:job.ExitCode
    $script:job.Dispose()
    $script:job = $null
    if ($script:lastResult) { $status.Text = $script:lastResult.message }
    else { $status.Text = "操作未完成（退出码 $exitCode）。请重试。" }
    if ($script:lastResult.ok -and $script:lastResult.files) {
        $progress.Value = 100
        $files.Items.Clear()
    } elseif ($script:lastResult.completedCount) {
        for ($i = 0; $i -lt $script:lastResult.completedCount -and $files.Items.Count; $i++) {
            $files.Items.RemoveAt(0)
        }
    }
    $choose.Enabled = $clear.Enabled = $login.Enabled = $true
    $send.Enabled = $files.Items.Count -gt 0
})

$choose.Add_Click({
    $dialog = New-Object Windows.Forms.OpenFileDialog
    try {
        $dialog.Multiselect = $true
        if ($dialog.ShowDialog($form) -eq 'OK') { Add-Files $dialog.FileNames }
    } finally { $dialog.Dispose() }
})
$clear.Add_Click({ $files.Items.Clear(); $send.Enabled = $false; $status.Text = '已清空文件列表。' })
$files.Add_DragEnter({
    if (-not $script:job -and $_.Data.GetDataPresent([Windows.Forms.DataFormats]::FileDrop)) { $_.Effect = 'Copy' }
})
$files.Add_DragDrop({ Add-Files ($_.Data.GetData([Windows.Forms.DataFormats]::FileDrop)) })
$send.Add_Click({ Start-Transfer 'send' @($files.Items) })
$script:loginAction = if ($CheckConnection) { 'prepare' } else { 'login' }
$login.Add_Click({ Start-Transfer $script:loginAction @() })
$open.Add_Click({
    try { Start-Process 'https://pan.quark.cn/list' -ErrorAction Stop }
    catch { $status.Text = '打不开浏览器，请手动访问 pan.quark.cn。' }
})
$form.Add_FormClosing({
    if ($script:job) {
        $_.Cancel = $true
        $status.Text = '正在等待夸克完成当前操作，请稍后关闭。'
    }
})

if ($SmokeTest) {
    if ($form.Controls.Count -ne 11) { throw 'Unexpected number of controls' }
    Add-Files @($PSCommandPath, $PSCommandPath)
    if ($files.Items.Count -ne 1 -or -not $send.Enabled) { throw 'File selection failed' }
    if ($CheckConnection) {
        $form.Show()
        $login.PerformClick()
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        while ($script:job -and [DateTime]::UtcNow -lt $deadline) {
            [Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 50
        }
        if (-not $script:lastResult) { throw "Button did not return a result. $($status.Text)" }
        Write-Output $status.Text
        if (-not $login.Enabled) { throw 'Authorization button stayed disabled' }
    }
    $timer.Dispose()
    $form.Dispose()
    Write-Output 'Desktop smoke test passed'
    return
}
[void]$form.ShowDialog()
$timer.Dispose()
$form.Dispose()
