#!/bin/bash
# Ubuntu performance tuning for the VPS (VMware guest); idempotent, run as root:
#   ssh oldgrowtopia-vps 'bash -s' < docker/vps-tune.sh
#
# Complements docker/vps-harden.sh (network buffers, BBR). Removes services this
# server never uses, lets the hypervisor schedule disk I/O, spreads NIC interrupts
# over the cores and keeps write-back and logs from causing bursts.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

# Unused services: snap (lxd), multipath on a single virtual disk, crash reporting.
if dpkg -s snapd >/dev/null 2>&1; then apt-get -y -qq purge snapd >/dev/null; rm -rf /snap /var/snap /var/lib/snapd; fi
apt-get -y -qq purge apport >/dev/null 2>&1 || true
systemctl disable --now multipathd.service multipathd.socket >/dev/null 2>&1 || true
systemctl disable --now motd-news.timer >/dev/null 2>&1 || true

# NIC interrupts (4 queues) spread over the 4 cores.
apt-get -y -qq install irqbalance >/dev/null
systemctl enable --now irqbalance >/dev/null 2>&1

# A virtual disk is scheduled by the hypervisor: no second scheduler in the guest.
cat > /etc/udev/rules.d/60-oldgrowtopia-scheduler.rules <<'EOF'
ACTION=="add|change", KERNEL=="sd[a-z]", ATTR{queue/scheduler}="none"
EOF
for q in /sys/block/sd?/queue/scheduler; do echo none > "$q"; done

# No access-time writes on reads.
if ! grep -qE '^\S+\s+/\s+ext4\s+\S*noatime' /etc/fstab; then
  sed -i -E 's#^(\S+\s+/\s+ext4\s+)defaults(\s)#\1defaults,noatime\2#' /etc/fstab
fi
mount -o remount,noatime /

# Write-back in small steady batches instead of large stalls; keep file metadata cached;
# server workloads do not need desktop scheduler autogrouping.
cat > /etc/sysctl.d/91-oldgrowtopia-performance.conf <<'EOF'
vm.dirty_background_ratio = 5
vm.dirty_ratio = 10
vm.vfs_cache_pressure = 50
kernel.sched_autogroup_enabled = 0
EOF
sysctl -q --system

# Journal size bounded (UFW and container logs are chatty).
mkdir -p /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/oldgrowtopia.conf <<'EOF'
[Journal]
SystemMaxUse=500M
MaxRetentionSec=1month
EOF
systemctl restart systemd-journald

echo "tuning applied: scheduler=$(cat /sys/block/sda/queue/scheduler) mount=$(findmnt -no OPTIONS / | tr ',' '\n' | grep -c noatime)noatime irqbalance=$(systemctl is-active irqbalance)"
