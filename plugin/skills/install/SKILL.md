---
name: install
description: Install the Meeting CRM on this Mac from scratch (checks Node, Docker and git, clones the repo, starts the local database, loads demo data, creates the login, starts the app and opens the setup wizard). Use when the user says "install the CRM", "set up meeting crm" or runs /meeting-crm:install.
---

# Install Meeting CRM

Goal: a working local app with the setup wizard open. Be brief with the user, ask only what is needed, never print passwords except the one login password at the end.

## 1. Check the requirements (no questions yet)

Run these and fix what is missing before going on:

```sh
git --version
node -v        # must be 22 or newer
docker info    # must succeed (Docker Desktop or Colima running)
```

- No git: tell the user to run `xcode-select --install`.
- Node below 22 or missing: `brew install node` (if Homebrew is missing, point to https://brew.sh).
- Docker missing or not running: `brew install colima docker && colima start`, or ask them to open Docker Desktop. Wait until `docker info` works.
- Wispr Flow missing (no `/Applications/Wispr Flow.app`): the CRM reads calls from it, so ask the user to sign up at https://ref.wisprflow.ai/divykairoth/oct (free to start, tell them it is the author's referral link) and offer to open the page. Installing can continue meanwhile.
- 8 GB of RAM is enough, but warn that the first start downloads several Docker images (a few minutes).

## 2. Ask three things

1. Their name (first and last).
2. Their email (it becomes their login on this Mac only).
3. What Wispr Flow calls them in transcripts (usually their first name).

## 3. Run the installer

If the current folder is already a checkout of this project (it has `scripts/install.sh`), use it. Otherwise the installer clones the repo into `~/meeting-crm`.

```sh
bash scripts/install.sh --name "<name>" --email "<email>" --wispr-name "<wispr name>"
# not in a checkout: curl -fsSL <raw url of scripts/install.sh> | bash -s -- --name ... --email ... --wispr-name ...
```

The installer has its own progress output. It can take 5 to 10 minutes the first time. If a step fails, read the error, fix the cause (usually Docker not running or a port in use) and run the same command again; it is safe to repeat.

## 4. Hand over

Tell the user, in two or three lines: the app is at http://localhost:5173/#/setup, their login email and the generated password (also saved in `.run/login.txt`), and that the wizard connects Claude, Wispr Flow and their calendar. Mention `/meeting-crm:start` and `/meeting-crm:stop`.
