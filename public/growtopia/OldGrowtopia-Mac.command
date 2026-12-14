#!/bin/bash
# OldGrowtopia setup for macOS.
#   bash OldGrowtopia-Mac.command fix     install the certificate + hosts entries, then check
#   bash OldGrowtopia-Mac.command check   only check, changes nothing
#   bash OldGrowtopia-Mac.command remove  remove the certificate and the hosts entries
# The certificate is the OldGrowtopia CA. It is name-constrained to growtopia1.com,
# growtopia2.com and the server IP, so it cannot vouch for any other site.
# No TLS bypass, VPN/proxy changes or account information.
set -u
export LC_ALL=C
GAME_IP=203.0.113.10
DOMAINS='growtopia1.com growtopia2.com www.growtopia1.com www.growtopia2.com'
CA_NAME='OldGrowtopia Hosts Private CA 34324353'
CA_SHA1=DCE235F0675E46A60F504C2D8A3072119D98BBAC
if [ "$(uname -s)" != Darwin ]; then
  echo 'Bu dosya macOS icindir / This tool requires macOS.'; exit 1
fi
MODE=${1:-check}
case "$MODE" in check|fix|remove) ;; *) echo 'Kullanim / Usage: bash OldGrowtopia-Mac.command [fix|check|remove]'; exit 1;; esac
WORK_DIR=$(mktemp -d /tmp/oldgrowtopia-check.XXXXXX) || exit 1
trap 'rm -f "$WORK_DIR/hosts" "$WORK_DIR/ca.crt" "$WORK_DIR/discovery" "$WORK_DIR/tls-error" "$WORK_DIR/login-form"; rmdir "$WORK_DIR"' EXIT
cat > "$WORK_DIR/ca.crt" <<'PEM'
-----BEGIN CERTIFICATE-----
MIIEdDCCAtygAwIBAgIRAJQcMp+4xSa2YIMyUJXa1CYwDQYJKoZIhvcNAQELBQAw
MTEvMC0GA1UEAwwmT2xkR3Jvd3RvcGlhIEhvc3RzIFByaXZhdGUgQ0EgMzQzMjQz
NTMwHhcNMjYxMDA5MTQzOTAwWhcNMzYxMDA2MTQzOTAwWjAxMS8wLQYDVQQDDCZP
bGRHcm93dG9waWEgSG9zdHMgUHJpdmF0ZSBDQSAzNDMyNDM1MzCCAaIwDQYJKoZI
hvcNAQEBBQADggGPADCCAYoCggGBANL/ZPosaoBGZZ/kMfhd9o934fBKpt0wq4wM
TI/tAy2FF9kVjShZmAotACFqIrd6NYIDRC7YSQQiljVSLjyvYq/TZ9ey2PDzI0CU
To+Z/d8rkFYS7ms7H7aOCZgrzGnIIMZ5Hs5zTaWD0gRhWwi/OyKHxYO4lA3R8uia
i7lkhD6f3IRjBP1pQ1RyPO8Rb7H2VQ9Z7DM8T71FXzB3MhFH3YYGqTT5aPl2tT/d
urnvIh297btiuWXdVa+oof3CNF2xiqck/lfCSMv14WOTIL3zBqCaPYRnIMLfGfK5
un1IIawz7RZtlZlfxq5RioACV1gbZauWJenc422k5SgkK8pgv2PeM5kC1U1gBCA3
+lsgaAd+ZmsFUaFLq75+Ks1uRMadApCNwyB3iw4gB8HssMAvna4JOZAzUok1ZiSe
CiU4AZ+gaz2wuXK//Kl+EtcX+M61MiclAHMXcp/0bfWsyNNcj2RWDDEU5IydFi+F
8i/lmUFM1iA7H2yQaMxW9tH9KET/twIDAQABo4GGMIGDMBIGA1UdEwEB/wQIMAYB
Af8CAQAwDgYDVR0PAQH/BAQDAgEGMB0GA1UdDgQWBBTgFIYDO52nwwW0QN6OH0kR
WyRbxjA+BgNVHR4BAf8ENDAyoDAwEIIOZ3Jvd3RvcGlhMS5jb20wEIIOZ3Jvd3Rv
cGlhMi5jb20wCocIW5dZGP////8wDQYJKoZIhvcNAQELBQADggGBAEH+hDzUKeYr
nD7k4VPWmUGqOtFelIvhSQ8IFmU344AUtDbqpyWgWjKs8ooNG6mKs/X+ufwrGw+F
WIYiPn/ceO6VTqRhWTXT75v7MEI9BTGpEdcbMgMRpZ1UPC050cjKkpoIEikGu69X
jFDsuhGTO/H5awWGk8N/lQahVX96qYHwVS2p81ergbg1otqrZiaFr+2atSp6+pNA
MH369cna5XgajAe2HLWyIwslZ7BjO/qRBdkfDrJ1/zYEBw7oUIRtcCllIxLy+iZt
s3hrImVgH/HIUyv7JswAiBzPED5bf9QqoR0ZVRX+p4+ogzLSY4+d1UvwWiyogzF/
37h51rijI3ZyqdnwSLJ58WNO6TswWklLEQCZExDzTV5BH3O10LtL6njHKVqgwWwq
N+Ql+GCRyuYCIn0hp2lsIg3csl3hGXPmXAYVt48T8pM86qGyDNiw3eDDfZAOB3aS
1uW+jaqAy0YVc6mVy42tWPzHSXio13aiwV3bBf6h3xS+Q3jYTc6qIw==
-----END CERTIFICATE-----
PEM

# Writes /etc/hosts without any growtopia1/2 name (ours or another server's) to $WORK_DIR/hosts.
strip_hosts() {
  # Preserve aliases sharing a line and unrelated hostnames, even with comments.
  awk '
    /^# OldGrowtopia discovery$/ { next }
    /^[[:space:]]*#/ || NF < 2 { print; next }
    {
      original=$0; comment=""; hash=index($0,"#")
      if (hash) { comment=substr($0,hash); $0=substr($0,1,hash-1) }
      result=$1; kept=0; removed=0
      for(i=2;i<=NF;i++) {
        name=tolower($i)
        if(name ~ /^(www\.)?growtopia[12]\.com\.?$/) removed++
        else { result=result " " $i; kept++ }
      }
      if(!removed) print original
      else if(kept) print result (comment!="" ? " " comment : "")
      else if(comment!="") print comment
    }
  ' /etc/hosts > "$WORK_DIR/hosts"
}

# Copies $WORK_DIR/hosts over /etc/hosts (with a backup) and flushes the DNS cache.
write_hosts() {
  BACKUP="/etc/hosts.oldgrowtopia.$(date -u +%Y%m%dT%H%M%SZ).$$.bak"
  sudo cp -p /etc/hosts "$BACKUP" || return 1
  sudo cp "$WORK_DIR/hosts" /etc/hosts || return 1
  sudo dscacheutil -flushcache || return 1
  sudo killall -HUP mDNSResponder || return 1
  echo "HOSTS: UPDATED; backup: $BACKUP"
}

ca_trusted() { security verify-cert -c "$WORK_DIR/ca.crt" >/dev/null 2>&1; }

if [ "$MODE" = remove ]; then
  echo 'OldGrowtopia kaldiriliyor / Removing OldGrowtopia...'
  echo 'Mac sifren istenecek (yazarken gorunmez) / Your Mac password will be asked (it stays invisible while typing).'
  sudo -v || exit 1
  sudo security remove-trusted-cert -d "$WORK_DIR/ca.crt" 2>/dev/null
  sudo security delete-certificate -Z "$CA_SHA1" /Library/Keychains/System.keychain >/dev/null 2>&1
  if ca_trusted; then echo 'CERTIFICATE: STILL_TRUSTED (remove it in Keychain Access)'; else echo 'CERTIFICATE: REMOVED'; fi
  strip_hosts || exit 1
  write_hosts || exit 1
  echo 'Kaldirildi / Removed.'
  exit 0
fi

echo 'OldGrowtopia Mac - baglanti raporu / connection report'
echo 'REPORT_VERSION: 3'
date -u '+UTC: %Y-%m-%dT%H:%M:%SZ'
echo "macOS: $(sw_vers -productVersion) / $(uname -m)"
for app in /Applications/Growtopia.app "$HOME/Applications/Growtopia.app"; do
  if [ -f "$app/Contents/Info.plist" ]; then
    echo "Growtopia: $(defaults read "$app/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo unknown)"
  fi
done

if [ "$MODE" = fix ]; then
  echo 'Growtopia kapali olmali. Sertifika ve 4 hosts kaydi kurulacak.'
  echo 'The game should be closed. The certificate and 4 hosts entries will be installed.'
  echo 'Mac sifren istenecek (yazarken gorunmez) / Your Mac password will be asked (it stays invisible while typing).'
  sudo -v || exit 1
  echo '[1/2] Sertifika / Certificate...'
  if ca_trusted; then
    echo 'CERTIFICATE: ALREADY_TRUSTED'
  else
    echo 'Acilan pencerede sifreni bir kez daha gir / Enter your password once more in the window that opens.'
    if sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$WORK_DIR/ca.crt" && ca_trusted; then
      echo 'CERTIFICATE: INSTALLED'
    else
      echo 'CERTIFICATE: FAILED (run the command again and allow the password window)'
      exit 1
    fi
  fi
  echo '[2/2] hosts...'
  strip_hosts || exit 1
  printf '\n# OldGrowtopia discovery\n' >> "$WORK_DIR/hosts"
  for domain in $DOMAINS; do printf '%s  %s\n' "$GAME_IP" "$domain" >> "$WORK_DIR/hosts"; done
  write_hosts || exit 1
elif ca_trusted; then echo "CERTIFICATE: TRUSTED ($CA_NAME)"
else echo 'CERTIFICATE: NOT_TRUSTED (run this tool with fix)'; fi

for domain in $DOMAINS; do
  ADDRESSES=$(dscacheutil -q host -a name "$domain" | awk '/ip_address:|ipv6_address:/{print $2}' | sort -u)
  if [ "$ADDRESSES" = "$GAME_IP" ]; then echo "DNS $domain: OK"
  else echo "DNS $domain: WRONG_OR_MISSING_TARGET (run this tool with fix)"; fi
done
PROXIES=$(scutil --proxy | awk '/HTTPEnable|HTTPSEnable|SOCKSEnable|ProxyAutoConfigEnable/{if($3==1)n++} END{print n+0}')
echo "SYSTEM_PROXY_ENABLED: $PROXIES"
INTERFACE=$(route -n get "$GAME_IP" 2>/dev/null | awk '/interface:/{print $2}')
case "$INTERFACE" in utun*|ppp*|ipsec*) echo 'GAME_ROUTE: TUNNEL (this alone does not prove a block)';;
  '') echo 'GAME_ROUTE: UNAVAILABLE';; *) echo 'GAME_ROUTE: DIRECT_INTERFACE';; esac

if curl --noproxy '*' -fsS --connect-timeout 5 --max-time 10 \
  --resolve "www.growtopia1.com:80:$GAME_IP" \
  'http://www.growtopia1.com/growtopia/server_data.php' -o "$WORK_DIR/discovery" 2>/dev/null &&
  grep -Fqx "server|$GAME_IP" "$WORK_DIR/discovery" && grep -Fqx 'port|17091' "$WORK_DIR/discovery"; then
  echo 'DIRECT_DISCOVERY_HTTP: OK'
else echo 'DIRECT_DISCOVERY_HTTP: FAILED'; fi

curl --noproxy '*' -fsS --connect-timeout 5 --max-time 10 \
  --resolve "www.growtopia1.com:443:$GAME_IP" \
  'https://www.growtopia1.com/growtopia/server_data.php' -o "$WORK_DIR/discovery" 2> "$WORK_DIR/tls-error"
TLS_RESULT=$?
if [ "$TLS_RESULT" = 0 ] && grep -Fqx "server|$GAME_IP" "$WORK_DIR/discovery"; then echo 'DISCOVERY_SYSTEM_TLS: OK'
elif [ "$TLS_RESULT" = 60 ]; then echo 'DISCOVERY_SYSTEM_TLS: CERTIFICATE_NOT_TRUSTED'
else echo "DISCOVERY_SYSTEM_TLS: FAILED (curl exit $TLS_RESULT)"; fi
if curl --noproxy '*' -fsS --connect-timeout 5 --max-time 10 'https://oldgrowtopia.com/api/ping' -o /dev/null 2>/dev/null; then
  echo 'PUBLIC_SITE_HTTPS: OK'
else echo 'PUBLIC_SITE_HTTPS: FAILED'; fi
# A healthy ping does not establish that the game's POST login page is reachable.
# Send only synthetic protocol data; never ask for an account or password.
if curl --noproxy '*' -fsS --connect-timeout 5 --max-time 10 \
  -A 'OldGrowtopia-Mac-Diagnostic/3' \
  --data-binary $'protocol|225\n' \
  'https://oldgrowtopia.com/player/login/dashboard' -o "$WORK_DIR/login-form" 2>/dev/null &&
  grep -Fq 'action="/player/growid/login/validate"' "$WORK_DIR/login-form" &&
  grep -Fq 'name="_token"' "$WORK_DIR/login-form" &&
  grep -Fq 'name="growId"' "$WORK_DIR/login-form" &&
  grep -Fq 'name="password"' "$WORK_DIR/login-form"; then
  echo 'PUBLIC_LOGIN_FORM_HTTPS: OK'
else echo 'PUBLIC_LOGIN_FORM_HTTPS: FAILED'; fi
echo 'GAME_UDP_17091: NOT_TESTED (requires a real Growtopia login)'
if [ "$MODE" = fix ]; then
  echo
  echo 'Kurulum tamam. Growtopia'"'"'yi acip GrowID'"'"'inle giris yapabilirsin.'
  echo 'Setup complete. Open Growtopia and log in with your GrowID.'
  echo
fi
echo 'Rapor sifre veya hesap bilgisi icermez. Bu sonucu destek sohbetine kopyalayabilirsin.'
echo 'This report contains no passwords or account data. Copy it to the support chat.'
