# WiseCode Exam Mode: Host Setup

Exam mode runs the whole system on one **host computer** in the exam hall. Students open the host's address
(for example `http://192.168.1.10`) from lab PCs on the same Wi-Fi or LAN. No internet is needed during the
exam. The API is described in [exam-api.md](./exam-api.md).

```
 Host PC (static IP) ── docker-compose.exam.yml
   app (port 80)  ── WiseCode backend + built frontend, APP_MODE=exam
   mongo, redis   ── exam data, sessions          ┐ internal Docker network,
   judge0-*       ── self-hosted code runner      ┘ no internet, not reachable from the LAN
         ▲
         │ HTTP + WebSocket, exam-hall LAN / Wi-Fi only
 Student PCs (browser)
```

## 1. Host requirements

| | Minimum | Recommended for ~100 students |
|---|---|---|
| CPU | x86_64, 4 cores | 8+ cores (Judge0 runs about one test case per core at a time) |
| RAM | 8 GB | 16 GB |
| Disk | 30 GB free, SSD | 50 GB SSD |
| OS | Ubuntu 22.04 LTS or 24.04 LTS | Ubuntu 22.04 LTS |
| Software | Docker Engine 24+ with the Compose plugin, `openssl` | |
| Network | Static IP on the exam LAN. Wired is preferred. | |

**x86_64 only.** The Judge0 images are published for x86_64 only. ARM machines (Raspberry Pi, Apple
Silicon Linux VMs, ARM laptops) can't run the code runner.

## 2. Judge0 and cgroup v2 (important)

Judge0 1.13.1 uses the `isolate` sandbox, which needs **cgroup v1**. Ubuntu 22.04 and later boot with
cgroup v2 by default. If you don't switch it, Judge0 starts, but every submission fails with an internal
error.

Check the current mode:

```bash
stat -fc %T /sys/fs/cgroup     # "cgroup2fs" = v2 (needs the fix), "tmpfs" = v1 (OK)
```

Switch to cgroup v1 (needs a reboot):

```bash
sudo sed -i 's/^GRUB_CMDLINE_LINUX="\(.*\)"/GRUB_CMDLINE_LINUX="\1 systemd.unified_cgroup_hierarchy=0"/' /etc/default/grub
sudo update-grub
sudo reboot
# afterwards:
stat -fc %T /sys/fs/cgroup     # must print tmpfs
```

Newer systemd releases (Ubuntu 25.04 and later) are dropping cgroup v1 support. Use **Ubuntu 22.04 or
24.04 LTS** for the host.

## 3. One-time installation

This needs internet: it downloads images and npm packages.

```bash
# 1. Docker (Ubuntu)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker

# 2. Code
git clone <your WiseCode repo> && cd WiseCode

# 3. Secrets and config: creates .env.exam and judge0/judge0.conf (both git-ignored)
./scripts/exam-init.sh

# 4. Review .env.exam:
#    EXAM_PUBLIC_URLS   = the address students type, e.g. http://192.168.1.10
#    EXAM_ALLOWED_CIDRS = your exam-hall subnet, e.g. 192.168.1.0/24
#    EXAM_HOST_CIDRS    = optional, restrict the dashboard to the host itself, e.g. 192.168.1.10/32,127.0.0.1

# 5. Build and start everything
docker compose --env-file .env.exam -f docker-compose.exam.yml up -d --build
docker compose --env-file .env.exam -f docker-compose.exam.yml ps      # all services "running"
curl http://localhost/health                                           # {"ok":true,"mongo":true,"redis":true}
```

A short alias saves typing:
`alias exam='docker compose --env-file .env.exam -f docker-compose.exam.yml'`. The commands below use it.

### Copy the problem bank

Copy the problems from your online database (Atlas) into the local exam database. Re-run this whenever
problems change; it only upserts.

```bash
exam run --rm app npm run exam:sync-problems -- --from "mongodb+srv://USER:PASS@cluster.mongodb.net/wisecode"
```

### Create the host (admin) account

```bash
exam run --rm -e ADMIN_PASSWORD='Str0ng!Passw0rd' app npm run exam:create-admin -- --email host@college.edu --name "Exam Host"
```

Sign in at `http://<host-ip>/` with that account to reach the host dashboard. To change the password, run
the same command again.

### Verify the code runner and the whole flow

The smoke test runs the reference solutions in C++, Java and JavaScript through Judge0, then simulates a
complete exam with three students. It uses a throwaway database (`wisecode_exam_smoketest`) and never
touches real data.

```bash
exam exec app npm run exam:smoke        # expect "N/N checks passed."
```

If the Judge0 checks fail with "Internal Error", the host is still on cgroup v2 (see section 2).

## 4. Network setup

1. **Give the host a static IP** on the exam LAN, either by DHCP reservation on the router or with netplan.
2. **Remove internet access for the exam network** during the exam. On the router, disable the WAN uplink
   or block outbound traffic for the student subnet. This is the strongest anti-cheating measure, because it
   blocks search engines and AI tools on lab PCs. The exam stack doesn't need the internet.
3. **Restrict who can connect.** Set `EXAM_ALLOWED_CIDRS` to the exam-hall subnet. Devices outside it get
   "This exam can only be taken from the exam hall network."
4. **Firewall on the host:** allow only HTTP from the subnet.
   `sudo ufw allow from 192.168.1.0/24 to any port 80 proto tcp && sudo ufw enable`
5. **Check that the server sees real student IPs.** From a lab PC, open `http://<host-ip>/api/exam/config`.
   `clientIp` must be that PC's address. If every PC shows the same `172.x.x.x` address, Docker isn't
   preserving source IPs. Seat binding would then refuse everyone after the first student, so fix this
   before the exam (usually by making sure Docker's iptables integration is enabled, which is the default).
6. **Wi-Fi:** one access point often struggles past 40–60 clients. Prefer wired lab PCs, or use several
   access points on the same subnet.

## 5. Exam day checklist

The day before:

- [ ] Exam network has no internet gateway: lab PCs get addresses by DHCP but no default route (or the
      router's WAN port is unplugged). From a lab PC, `ping <host-ip>` works and `ping 8.8.8.8` fails.
- [ ] Stack started: `exam up -d --build` (the first build needs internet), then `exam ps`.
- [ ] Problems synced and the host account created (section 3).
- [ ] Exam created at `http://<host-ip>/host` → **New exam**: duration, languages, points, groups and pools.
      The form refuses a pool that is too small or has problems without hidden tests.
- [ ] Roll list imported: **Candidates** → upload the CSV (`rollNumber,name,group`) → **Preview** → fix
      every row with an error → **Import**.
- [ ] Rehearsal on a throwaway exam: open, sign in from two PCs, start, run and submit in each language, end.
- [ ] Optional load test: `node backend/scripts/examLoadTest.js --url http://<host-ip> --setup --admin-email … --admin-password … --students 100`
      (temporarily `EXAM_TRUST_PROXY=true`, then back to `false`). Set `EXAM_JUDGE_CONCURRENCY` to what it suggests.

Before students arrive:

- [ ] Host booted. `stat -fc %T /sys/fs/cgroup` prints `tmpfs`.
- [ ] `exam ps`: all services are running. `curl http://localhost/health` returns `"ok":true`.
- [ ] Problems are synced (`exam:sync-problems`, while internet is still available).
- [ ] `exam exec app npm run exam:smoke` passes.
- [ ] Internet uplink for the exam network is disabled.
- [ ] From one lab PC, `http://<host-ip>/api/exam/config` shows `clientAllowed: true` and the PC's own IP.

Run the exam:

1. Host dashboard: create the exam (duration, languages, groups and question pools), import the roll list
   CSV (`rollNumber,name,group`), then **Publish** it (opens sign-in).
2. **Overview → Projector view**: shows the student URL, a large QR code, the **access code** and the countdown.
3. Students sign in with their roll number and the access code, and wait in the lobby.
4. **Start**. Watch the live monitor: disconnected students, focus and fullscreen loss, flagged students.
5. A student needs to move to another PC: **Candidates → Reset IP** on their row. They sign in on the new PC and
   their work is kept.
6. A problem in the hall: **Pause**, then **Resume** (the time lost is added back). Use **Extend** for
   everyone or for one student.
7. **End**, or let the time run out. Every unsubmitted draft is auto-submitted and judged.

Afterwards:

- [ ] Wait until the monitor shows no judging pending.
- [ ] Download **results.csv** and **results.json**.
- [ ] Run the **plagiarism** report and review the flagged pairs side by side.
- [ ] Back up: `./scripts/exam-backup.sh` (writes `backups/wisecode_exam-<time>.archive.gz`). Copy it off
      the host.
- [ ] Re-enable the internet uplink if needed.

## 6. Operations

| Task | Command |
|---|---|
| Logs | `exam logs -f app` (Judge0: `exam logs -f judge0-workers`) |
| Restart after a crash or power loss | `exam up -d`. Attempts, drafts and the clock are stored in MongoDB. Pending submissions are judged again on startup. |
| Stop | `exam down` (data is kept in Docker volumes) |
| Wipe all exam data | `exam down -v` (**deletes everything**; back up first) |
| Back up | `./scripts/exam-backup.sh` |
| Restore | `exam exec -T mongo mongorestore --archive --gzip --drop < backups/<file>` |
| Update the app | `git pull && exam up -d --build` (do it between exams, not during one) |
| Offline install on another host | `docker save wisecode-exam-app:local judge0/judge0:1.13.1 mongo:7.0.14 redis:7.2.4 postgres:16.2 \| gzip > exam-images.tar.gz`, then `docker load` on the new host |

## 7. Configuration reference

The full list with comments is in `.env.exam.example`. The main settings:

| Variable | Default | Meaning |
|---|---|---|
| `EXAM_PUBLIC_URLS` | auto-detected | Addresses shown to students on the dashboard and QR code. |
| `EXAM_HTTP_PORT` | `80` | Host port for the app. |
| `EXAM_ALLOWED_CIDRS` | private ranges | Networks students may connect from. |
| `EXAM_HOST_CIDRS` | none | Extra restriction for the host dashboard. |
| `EXAM_ONE_CANDIDATE_PER_IP` | `true` | Refuse a second student on the same computer. |
| `EXAM_JUDGE_CONCURRENCY` | `4` | Simultaneous Judge0 jobs from the app. Raise it with more CPU cores. |
| `EXAM_MAX_SUBMISSIONS_PER_QUESTION` | `25` | Manual submissions per question per student. |
| `EXAM_FLAG_EVENTS` | `3` | Proctor events before a student is flagged. |
| `EXAM_PLAGIARISM_THRESHOLD` | `0.8` | Similarity at which pairs are reported. |
| `COOKIE_SECURE` | `false` in exam mode | Keep this `false` on plain-HTTP LANs, or sign-in breaks. |

## 8. Limits of software anti-cheating

These are not prevented by the software. Cover them with invigilation and network setup:

- **Phones and smartwatches.** Collect them, or have invigilators watch for them.
- **A personal hotspot or USB modem on a lab PC.** Lab PCs with their own Wi-Fi adapters can reach the
  internet outside the exam network. Disable those adapters, or use wired-only PCs.
- **Browser-level detection** (fullscreen exit, tab switch, paste blocking, devtools) is detection and
  deterrence only. A determined student can bypass it, but every attempt is logged for invigilators. For a
  real lockdown, use [Safe Exam Browser](https://safeexambrowser.org) (Windows and macOS) on the lab PCs.
- **Talking and sharing paper.** Different question sets per student, shuffled order and the plagiarism
  report reduce the value of copying, but they don't stop it.
