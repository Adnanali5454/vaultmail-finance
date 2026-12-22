# Set up VaultMail, step by step

VaultMail is a money dashboard made from your bank alert emails. It is free and open source. This guide is for people who have not done this before.

## 1. Install three free tools

| Tool | Why you need it | Check it works |
|---|---|---|
| [Git](https://git-scm.com/downloads) | Downloads the code | `git --version` |
| [Node.js](https://nodejs.org) 22 or newer | Runs the app | `node -v` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Runs the database | `docker ps` |

Open Docker Desktop once and leave it running. Then open a terminal: **Terminal** on Mac or Linux, **Git Bash** on Windows (it comes with Git).

## 2. Download VaultMail

```bash
git clone https://github.com/Adnanali5454/vaultmail-finance.git
cd vaultmail-finance
```

## 3. Let it read your bank emails

VaultMail reads Gmail through Google, so Google needs to know your copy of the app.

1. Open the [Google Cloud Console](https://console.cloud.google.com) and make a new project.
2. Search for **Gmail API** and press **Enable**.
3. Set up the **OAuth consent screen**. Keep it in Testing, and add your own Gmail address as a test user.
4. Open **Credentials**, then **Create credentials**, then **OAuth client ID**, then **Web application**.
5. Under **Authorized redirect URIs** add `http://localhost:3000/api/oauth/google/callback`.
6. Copy the client ID and the client secret.

## 4. Make your settings file

```bash
npm install
node scripts/gen-env.mjs --url http://localhost:3000
```

This writes `.env.local` with fresh secrets. Open it and fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## 5. Start it

```bash
docker compose -f deploy/docker-compose.yml up -d
bash scripts/apply-schema.sh
node scripts/create-owner.mjs --email you@example.com
npm run dev
```

Use your own email in the third line. It prints your password once, so save it.

## 6. Your first five minutes

1. Open http://localhost:3000 and sign in.
2. Open **Settings**, then **Inboxes**, and connect Gmail.
3. Press **Sync now**.
4. Open **Transactions** and check them against your bank statement.
5. Fix a tag once. It remembers that shop next time.

## When you are ready for real people

While the Google app is in Testing, you may need to connect Gmail again every 7 days. To run it all the time, follow [SELF_HOSTING.md](SELF_HOSTING.md). This is your bank data, so keep it behind a strong password and never share `.env.local`.

## If something goes wrong

| What you see | What to do |
|---|---|
| `redirect_uri_mismatch` from Google | The address in step 3 must match exactly, with no slash at the end. |
| `Access blocked` from Google | Add your Gmail address as a test user. |
| No transactions after a sync | Your bank's email format may not be supported yet. See CONTRIBUTING. |

## Good to know

- Gmail only.
- Built for Indian bank and UPI emails.
- It is a tracker. Your bank statement is still the final word.

The install, the settings step, the type check and the tests were run on a clean copy on 22 December 2026. The Google steps were not, because they need your own account.

## Stuck?

- Open an [issue](https://github.com/Adnanali5454/vaultmail-finance/issues) and say which step you were on.
- Want it set up for you? Visit [landingease.com](https://landingease.com).
