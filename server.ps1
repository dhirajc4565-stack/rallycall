param(
  [int]$Port = 8080,
  [string]$Root = $(if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path })
)

$source = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;

public static class RallyStaticServer
{
    private static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        { ".html", "text/html; charset=utf-8" },
        { ".js",   "application/javascript; charset=utf-8" },
        { ".css",  "text/css; charset=utf-8" },
        { ".json", "application/json; charset=utf-8" },
        { ".png",  "image/png" },
        { ".svg",  "image/svg+xml" },
        { ".ico",  "image/x-icon" }
    };

    public static void Run(int port, string root)
    {
        string fullRoot = Path.GetFullPath(root);
        TcpListener listener = TcpListener.Create(port);
        listener.Start(64);
        Console.WriteLine("RallyCall server running at http://localhost:" + port + " (Ctrl+C to stop)");

        while (true)
        {
            TcpClient client = listener.AcceptTcpClient();
            Task.Run(() => HandleClient(client, fullRoot));
        }
    }

    private static void HandleClient(TcpClient client, string fullRoot)
    {
        try
        {
            client.ReceiveTimeout = 2000;
            client.SendTimeout = 5000;
            using (client)
            using (NetworkStream stream = client.GetStream())
            using (StreamReader reader = new StreamReader(stream, Encoding.ASCII, false, 1024, true))
            {
                string reqLine = reader.ReadLine();
                if (string.IsNullOrWhiteSpace(reqLine)) return;

                string headerLine;
                while (!string.IsNullOrEmpty(headerLine = reader.ReadLine())) { }

                string[] parts = reqLine.Split(' ');
                if (parts.Length < 2) return;

                string rawPath = parts[1];
                int qIdx = rawPath.IndexOf('?');
                string cleanPath = qIdx >= 0 ? rawPath.Substring(0, qIdx) : rawPath;
                if (cleanPath == "/") cleanPath = "/index.html";

                string relPath = Uri.UnescapeDataString(cleanPath.TrimStart('/')).Replace('/', Path.DirectorySeparatorChar);
                string filePath = Path.GetFullPath(Path.Combine(fullRoot, relPath));

                if (filePath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase) && File.Exists(filePath))
                {
                    string ext = Path.GetExtension(filePath);
                    string ct = Mime.ContainsKey(ext) ? Mime[ext] : "application/octet-stream";
                    byte[] bytes = File.ReadAllBytes(filePath);
                    byte[] hdr = Encoding.ASCII.GetBytes(
                        "HTTP/1.1 200 OK\r\nContent-Type: " + ct +
                        "\r\nContent-Length: " + bytes.Length +
                        "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
                    );
                    stream.Write(hdr, 0, hdr.Length);
                    stream.Write(bytes, 0, bytes.Length);
                }
                else
                {
                    byte[] body = Encoding.UTF8.GetBytes("404 Not Found");
                    byte[] hdr = Encoding.ASCII.GetBytes(
                        "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: " + body.Length +
                        "\r\nConnection: close\r\n\r\n"
                    );
                    stream.Write(hdr, 0, hdr.Length);
                    stream.Write(body, 0, body.Length);
                }
                stream.Flush();
            }
        }
        catch
        {
            // Ignore speculative disconnects and socket timeouts
        }
    }
}
"@

Add-Type -TypeDefinition $source -Language CSharp
[RallyStaticServer]::Run($Port, $Root)
