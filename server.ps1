param(
  [int]$Port = 8080,
  [string]$Root = $(if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path })
)

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".png"  = "image/png"
  ".svg"  = "image/svg+xml"
  ".ico"  = "image/x-icon"
}

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "RallyCall server running at http://localhost:$Port (Ctrl+C to stop)"

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
      $reqLine = $reader.ReadLine()
      while ($reader.ReadLine()) {}

      if ([string]::IsNullOrWhiteSpace($reqLine)) {
        $client.Close()
        continue
      }

      $rawPath = ($reqLine -split " ")[1]
      $cleanPath = ($rawPath -split "\?")[0]
      if ($cleanPath -eq "/") { $cleanPath = "/index.html" }
      $relPath = [Uri]::UnescapeDataString($cleanPath.TrimStart("/")) -replace "/", "\"
      $fullRoot = [System.IO.Path]::GetFullPath($Root)
      $filePath = [System.IO.Path]::GetFullPath((Join-Path $fullRoot $relPath))

      if ($filePath.StartsWith($fullRoot, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path $filePath -PathType Leaf)) {
        $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
        $ct = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { "application/octet-stream" }
        $bytes = [System.IO.File]::ReadAllBytes($filePath)
        $hdr = [System.Text.Encoding]::ASCII.GetBytes(
          "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
        )
        $stream.Write($hdr, 0, $hdr.Length)
        $stream.Write($bytes, 0, $bytes.Length)
      } else {
        $body = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
        $hdr = [System.Text.Encoding]::ASCII.GetBytes(
          "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
        )
        $stream.Write($hdr, 0, $hdr.Length)
        $stream.Write($body, 0, $body.Length)
      }
      $stream.Flush()
    } catch {
      # Ignore transient client disconnects
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
