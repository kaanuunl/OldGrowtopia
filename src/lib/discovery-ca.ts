import fs from "node:fs";
import path from "node:path";
import { X509Certificate } from "node:crypto";

/**
 * The discovery certificate authority players trust on their device.
 *
 * Since Growtopia 5.59 (October 2026) the client checks the certificate of
 * www.growtopia1.com against the device's trust store. The proxy presents a
 * leaf signed by this private CA, so every device trusts the CA once - the
 * same setup other private servers use. The CA is name-constrained to the
 * discovery names and the server IP: trusting it vouches for no other site.
 *
 * Only the public certificate is read here, never the key.
 */
const CA_FILE = process.env.DISCOVERY_CA_CERT || path.join(process.cwd(), "certs", "discovery", "ca.crt");

export const CA_FILENAME = "oldgrowtopia-ca.crt";
export const WINDOWS_FILENAME = "OldGrowtopia.bat";

export type DiscoveryCa = {
  /** PEM of the certificate alone. */
  pem: string;
  /** Common name - what iOS, macOS and Windows show in their settings. */
  name: string;
  /** SHA-1 thumbprint, the id Windows' certutil removes it by. */
  thumbprint: string;
};

/** The CA, or null when the file is missing or holds anything but one CA certificate. */
export function discoveryCa(): DiscoveryCa | null {
  let text: string;
  try {
    text = fs.readFileSync(CA_FILE, "utf8");
  } catch {
    return null;
  }
  // Exactly one certificate block: a key pasted into the file is never served.
  const blocks = text.match(/-----BEGIN [A-Z0-9 ]+-----/g) ?? [];
  if (blocks.length !== 1 || blocks[0] !== "-----BEGIN CERTIFICATE-----") return null;

  const cert = new X509Certificate(text);
  if (!cert.ca) return null;
  return {
    pem: cert.toString(),
    name: /^CN=(.+)$/m.exec(cert.subject)?.[1]?.trim() ?? "OldGrowtopia",
    thumbprint: cert.fingerprint.replace(/:/g, ""),
  };
}

/**
 * Windows setup script, like the one-click installers of other servers.
 *
 * Asks for administrator rights, adds the CA to the machine's trusted roots,
 * replaces every Growtopia line of the hosts file with ours and flushes the
 * DNS cache. `OldGrowtopia.bat remove` undoes both. Messages stay ASCII: the
 * console code page mangles anything else.
 */
export function windowsInstaller(host: string, domains: readonly string[], ca: DiscoveryCa): string {
  if (!/^[A-Za-z0-9.:-]+$/.test(host)) throw new Error("Unexpected game host");

  const certLines = ca.pem.trim().split(/\r?\n/).map((line) => `echo ${line}`);
  const hostLines = domains.map((domain) => `echo ${host}  ${domain}`);

  return [
    "@echo off",
    "setlocal EnableExtensions",
    "title OldGrowtopia",
    "rem OldGrowtopia setup for Windows.",
    `rem Trusts the OldGrowtopia certificate (valid only for ${domains.filter((d) => !d.startsWith("www.")).join(", ")} and ${host})`,
    "rem and points the Growtopia discovery names at the server in the hosts file.",
    "rem To undo: OldGrowtopia.bat remove",
    "",
    'set "OGT_SELF=%~f0"',
    'set "OGT_ARG=%~1"',
    'set "HOSTS=%SystemRoot%\\System32\\drivers\\etc\\hosts"',
    'set "OGT_TMP=%TEMP%\\oldgrowtopia-hosts.tmp"',
    `set "OGT_CERT=%TEMP%\\${CA_FILENAME}"`,
    "",
    "rem fltmc only works for administrators.",
    "fltmc >nul 2>&1",
    "if errorlevel 1 goto elevate",
    'if /i "%OGT_ARG%"=="remove" goto remove',
    "",
    "echo [1/3] Sertifika kuruluyor / Installing the certificate...",
    "(",
    ...certLines,
    ')>"%OGT_CERT%" || goto failcert',
    'certutil -f -addstore Root "%OGT_CERT%" >nul',
    "if errorlevel 1 goto failcert",
    'del "%OGT_CERT%" >nul 2>&1',
    "",
    "echo [2/3] hosts guncelleniyor / Updating hosts...",
    'if exist "%HOSTS%" if not exist "%HOSTS%.oldgrowtopia.bak" copy /y "%HOSTS%" "%HOSTS%.oldgrowtopia.bak" >nul',
    "call :strip || goto failhosts",
    "(",
    "echo.",
    ...hostLines,
    ')>>"%HOSTS%" || goto failhosts',
    "",
    "echo [3/3] DNS onbellegi temizleniyor / Flushing DNS...",
    "ipconfig /flushdns >nul",
    "echo.",
    "echo Kurulum tamam. Growtopia'yi acip GrowID'inle giris yapabilirsin.",
    "echo Setup complete. Open Growtopia and log in with your GrowID.",
    "echo.",
    "pause",
    "exit /b 0",
    "",
    ":remove",
    "echo Sertifika kaldiriliyor / Removing the certificate...",
    `certutil -delstore Root ${ca.thumbprint} >nul 2>&1`,
    "echo hosts temizleniyor / Cleaning hosts...",
    "call :strip || goto failhosts",
    "ipconfig /flushdns >nul",
    "echo Kaldirildi / Removed.",
    "pause",
    "exit /b 0",
    "",
    "rem Drops every growtopia1/2 line (ours or another server's).",
    ":strip",
    'if not exist "%HOSTS%" exit /b 0',
    'findstr /v /i /l /c:"growtopia1.com" /c:"growtopia2.com" "%HOSTS%" >"%OGT_TMP%"',
    'copy /y "%OGT_TMP%" "%HOSTS%" >nul || (del "%OGT_TMP%" >nul 2>&1 & exit /b 1)',
    'del "%OGT_TMP%" >nul 2>&1',
    "exit /b 0",
    "",
    ":elevate",
    "echo Yonetici izni isteniyor / Asking for administrator permission...",
    'if /i "%OGT_ARG%"=="remove" (',
    '  powershell -NoProfile -Command "Start-Process -FilePath $env:OGT_SELF -ArgumentList remove -Verb RunAs"',
    ") else (",
    '  powershell -NoProfile -Command "Start-Process -FilePath $env:OGT_SELF -Verb RunAs"',
    ")",
    "if errorlevel 1 (",
    "  echo Yonetici izni verilmedi / Administrator permission was not given.",
    "  pause",
    ")",
    "exit /b",
    "",
    ":failcert",
    'del "%OGT_CERT%" >nul 2>&1',
    "echo.",
    "echo Sertifika kurulamadi / The certificate could not be installed.",
    "pause",
    "exit /b 1",
    "",
    ":failhosts",
    "echo.",
    "echo hosts dosyasi yazilamadi; antivirus engelliyor olabilir.",
    "echo The hosts file could not be written; an antivirus may be blocking it.",
    "pause",
    "exit /b 1",
    "",
  ].join("\r\n");
}
