#!/bin/bash
# Host hardening and network tuning for the Ubuntu VPS; idempotent, run as root:
#   ssh oldgrowtopia-vps 'bash -s' < docker/vps-harden.sh
#   ssh oldgrowtopia-vps 'SSH_PORT=2222 SSH_KEEP_22=1 bash -s' < docker/vps-harden.sh  (then without SSH_KEEP_22)
#
# Layers below the application: kernel network/info-leak settings, key-only SSH
# with short login windows, fail2ban with repeat-offender bans, per-source rate
# limits in front of the published Docker ports (UFW does not see that traffic),
# and automatic security updates. Docker ports themselves are published only by
# docker/compose.prod.yml (TCP 80/443, UDP 17091).
set -euo pipefail
iface=$(ip -o -4 route show to default | awk '{print $5; exit}')

cat > /etc/sysctl.d/90-oldgrowtopia.conf <<'EOF'
# Game traffic: room for UDP bursts from many ENet clients; BBR + fq for TCP.
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.core.rmem_default = 1048576
net.core.wmem_default = 1048576
net.core.netdev_max_backlog = 16384
net.core.somaxconn = 4096
net.ipv4.tcp_max_syn_backlog = 8192
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.ipv4.tcp_slow_start_after_idle = 0
net.netfilter.nf_conntrack_max = 262144
vm.swappiness = 10
# Network hardening (ip_forward stays on for Docker).
net.ipv4.tcp_syncookies = 1
net.ipv4.tcp_rfc1337 = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.secure_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv4.icmp_echo_ignore_broadcasts = 1
net.ipv4.icmp_ignore_bogus_error_responses = 1
# Kernel information and attack surface.
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
net.core.bpf_jit_harden = 2
kernel.yama.ptrace_scope = 1
kernel.sysrq = 0
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
fs.protected_fifos = 2
fs.protected_regular = 2
fs.suid_dumpable = 0
EOF
modprobe tcp_bbr 2>/dev/null || true
modprobe nf_conntrack 2>/dev/null || true
echo tcp_bbr > /etc/modules-load.d/oldgrowtopia.conf
sysctl -q --system

# SSH: keys only (00-oldgrowtopia.conf), short login window, no forwarding.
cat > /etc/ssh/sshd_config.d/01-oldgrowtopia-hardening.conf <<'EOF'
MaxAuthTries 3
LoginGraceTime 20
MaxStartups 10:30:60
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
PermitTunnel no
PermitUserEnvironment no
ClientAliveInterval 300
ClientAliveCountMax 2
AllowUsers root
EOF
# SSH port (SSH_PORT): move off 22 in two runs. With SSH_KEEP_22=1 both ports listen
# until a login on the new one is confirmed; the next run without it closes 22.
ssh_port=${SSH_PORT:-22}
ports="Port $ssh_port"
[ "$ssh_port" != 22 ] && [ "${SSH_KEEP_22:-}" = 1 ] && ports=$(printf 'Port 22\nPort %s' "$ssh_port")
printf '%s\n' "$ports" > /etc/ssh/sshd_config.d/02-oldgrowtopia-port.conf
ufw limit "$ssh_port/tcp" comment ssh >/dev/null
if [ "$ssh_port" != 22 ] && [ "${SSH_KEEP_22:-}" != 1 ]; then
  ufw delete limit 22/tcp >/dev/null 2>&1 || true
fi
sshd -t
# Ubuntu 24.04 starts sshd from ssh.socket; its generator reads the Port lines.
systemctl daemon-reload
systemctl restart ssh.socket 2>/dev/null || true
systemctl reload ssh 2>/dev/null || true
cat > /etc/fail2ban/jail.d/oldgrowtopia.local <<EOF
[sshd]
enabled = true
backend = systemd
port = $(grep -h '^Port ' /etc/ssh/sshd_config.d/02-oldgrowtopia-port.conf | awk '{print $2}' | paste -sd, -)
maxretry = 5
bantime = 1h
EOF

# fail2ban. Bans of port scanners and repeat offenders also cover the Docker-published
# ports: that traffic is forwarded, so a second nftables table hooks `forward`.
cat > /etc/fail2ban/jail.d/oldgrowtopia-recidive.local <<'EOF'
[recidive]
enabled = true
logpath = /var/log/fail2ban.log
action = nftables[type=allports, name=recidive]
         nftables[type=allports, name=recidive-docker, table=f2b-docker, chain_hook=forward]
findtime = 1d
bantime = 1w
maxretry = 3
EOF
cat > /etc/fail2ban/filter.d/ogt-portscan.conf <<'EOF'
# TCP probes of closed ports, as logged by UFW (nmap-style scans).
[Definition]
failregex = \[UFW BLOCK\] .* SRC=<HOST> .*PROTO=TCP
ignoreregex =
EOF
cat > /etc/fail2ban/jail.d/oldgrowtopia-portscan.local <<'EOF'
[ogt-portscan]
enabled = true
filter = ogt-portscan
logpath = /var/log/ufw.log
backend = auto
findtime = 2m
maxretry = 8
bantime = 1d
action = nftables[type=allports, name=portscan]
         nftables[type=allports, name=portscan-docker, table=f2b-docker, chain_hook=forward]
EOF
systemctl restart fail2ban

# ICMP echo: answered, but at most 10 per second (ping floods are dropped).
if ! grep -q 'echo-request -m limit' /etc/ufw/before.rules; then
  sed -i 's/^-A ufw-before-input -p icmp --icmp-type echo-request -j ACCEPT$/-A ufw-before-input -p icmp --icmp-type echo-request -m limit --limit 10\/second --limit-burst 20 -j ACCEPT\n-A ufw-before-input -p icmp --icmp-type echo-request -j DROP/' /etc/ufw/before.rules
  ufw reload >/dev/null
fi

# Audit trail for accounts, SSH, secrets, the ops tooling and kernel modules.
DEBIAN_FRONTEND=noninteractive apt-get -y -qq install auditd >/dev/null
cat > /etc/audit/rules.d/oldgrowtopia.rules <<'EOF'
-w /etc/passwd -p wa -k identity
-w /etc/shadow -p wa -k identity
-w /etc/group -p wa -k identity
-w /etc/sudoers -p wa -k sudo
-w /etc/sudoers.d/ -p wa -k sudo
-w /etc/ssh/ -p wa -k sshd
-w /root/.ssh/ -p wa -k ssh-keys
-w /opt/oldgrowtopia/shared/ -p wa -k ogt-secrets
-w /usr/local/sbin/ -p wa -k ogt-tools
-w /etc/systemd/system/ -p wa -k systemd
-w /etc/cron.d/ -p wa -k cron
-w /var/spool/cron/ -p wa -k cron
-w /etc/docker/ -p wa -k docker
-a always,exit -F arch=b64 -S init_module,finit_module,delete_module -k modules
EOF
augenrules --load >/dev/null 2>&1 || true
systemctl enable --now auditd >/dev/null 2>&1

# Per-source limits for traffic to Docker-published ports (DOCKER-USER sees it; UFW does not).
cat > /usr/local/sbin/ogt-firewall <<EOF
#!/bin/sh
# Applied after Docker starts (ogt-firewall.service); safe to rerun.
set -e
iptables -N OGT-LIMITS 2>/dev/null || iptables -F OGT-LIMITS
iptables -A OGT-LIMITS -m conntrack --ctstate INVALID -j DROP
# Game UDP: a real client sends tens of packets per second; floods from one source stop here.
iptables -A OGT-LIMITS -p udp --dport 17091 -m hashlimit --hashlimit-mode srcip --hashlimit-above 1500/sec --hashlimit-burst 3000 --hashlimit-name ogt-udp -j DROP
# Discovery TCP 80/443: new connections and parallel connections per source.
iptables -A OGT-LIMITS -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW -m hashlimit --hashlimit-mode srcip --hashlimit-above 20/sec --hashlimit-burst 40 --hashlimit-name ogt-tcp -j DROP
iptables -A OGT-LIMITS -p tcp -m multiport --dports 80,443 -m connlimit --connlimit-above 40 --connlimit-mask 32 -j REJECT --reject-with tcp-reset
iptables -A OGT-LIMITS -j RETURN
iptables -N DOCKER-USER 2>/dev/null || true
iptables -C DOCKER-USER -i $iface -j OGT-LIMITS 2>/dev/null || iptables -I DOCKER-USER -i $iface -j OGT-LIMITS
EOF
chmod 700 /usr/local/sbin/ogt-firewall
cat > /etc/systemd/system/ogt-firewall.service <<'EOF'
[Unit]
Description=OldGrowtopia per-source limits for Docker-published ports
After=docker.service
Requires=docker.service
PartOf=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/ogt-firewall
[Install]
WantedBy=multi-user.target docker.service
EOF
systemctl daemon-reload
systemctl enable ogt-firewall.service >/dev/null 2>&1
systemctl restart ogt-firewall.service

# Security updates install themselves daily (no automatic reboot).
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now unattended-upgrades >/dev/null 2>&1

echo "hardening applied (public interface: $iface)"
