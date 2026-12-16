# web-app-ci-demo

A small web app that shows **CI/CD end to end**: every push to `main` is tested, packaged as a Docker image, scanned, published, and deployed to a real server automatically. The page shows which release is live, so you can watch a change go out.

```
git push ─► Lint & test ─► Build image ─► Smoke test ─► Security scan ─► Publish to GHCR ─► Deploy over SSH
                                                                                              │
                                                     health check passes? ── yes ─► live ◄────┘
                                                                          └─ no ──► roll back to previous release
```

## Try it: make a change and watch it deploy

1. Edit the headline in [`public/index.html`](public/index.html).
2. Commit and push to `main`:
   ```sh
   git commit -am "Change the headline"
   git push
   ```
3. Open the **Actions** tab and watch the **CI/CD** run go through `Lint & test` → `Build, scan & publish image` → `Deploy to production`.
4. Reload the site: the new headline is live, and **Version** shows the new `sha-xxxxxxx` tag, the first 7 characters of your commit.

Things to try in class:

| Experiment                                            | What happens                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| Break a test in `test/app.test.js` and push           | `Lint & test` fails; nothing is built or deployed                    |
| Open a pull request                                   | Tests and the image build run, but nothing is published or deployed |
| Make `/readyz` return 503 in `src/app.js` and push    | Deploy fails its health check and the server rolls back by itself   |
| Re-run the `Deploy` job of an older successful run    | That older release goes live again (manual rollback)                |

## Run it locally

Needs Node.js 26.

```sh
npm install
npm run dev        # http://localhost:3000
npm test
npm run lint
```

Or with Docker:

```sh
docker build -t web-app-ci-demo .
docker run --rm -p 3000:3000 web-app-ci-demo
```

## What makes it "production style"

- **Health endpoints:** `/healthz` (process is alive) and `/readyz` (ready for traffic). Docker and the deploy script use them.
- **Graceful shutdown:** on `docker stop` the app stops taking traffic, finishes in-flight requests, then exits.
- **Config from environment variables**, structured JSON logs, request IDs, security headers, JSON errors that never leak internals.
- **Docker image:** multi-stage build, production dependencies only, runs as a non-root user, npm removed, built-in health check.
- **On the server:** read-only filesystem, no Linux capabilities, memory and CPU limits, log rotation, auto-restart.
- **Pipeline:** every release has an immutable `sha-xxxxxxx` image tag, the image is smoke-tested and scanned before it is published, one deploy runs at a time, and a bad release is rolled back automatically.

## Project layout

```
src/server.js            HTTP server and graceful shutdown
src/app.js               routes: page, /api/info, /healthz, /readyz
src/config.js            settings from environment variables
public/                  the web page (HTML, CSS, JS)
test/                    unit tests (node:test)
Dockerfile               how the image is built
deploy/compose.yaml      how the image runs on the server
deploy/deploy.sh         runs on the server: pull, restart, health check, roll back
.github/workflows/       the CI/CD pipeline
```

## Set up the server (once)

The pipeline already runs on every push. Tests, build and publish work right away. Deploying needs a server, and it stays switched off until you complete these steps.

### 1. Prepare a Linux server

Any VPS or cloud VM, such as an AWS EC2 instance, with **Docker Engine 25+** and the Compose plugin, reachable over SSH. Log in with your usual key (on EC2, your `.pem` key pair as `ubuntu` on Ubuntu or `ec2-user` on Amazon Linux) and create a separate `deploy` user for the pipeline:

```sh
sudo useradd -m -s /bin/bash deploy
sudo usermod -aG docker deploy          # lets the deploy user run Docker
sudo mkdir -p /opt/web-app-ci-demo
sudo chown deploy:deploy /opt/web-app-ci-demo
```

Allow inbound port 80 in the firewall. To use a different port, copy `deploy/server.env.example` to `/opt/web-app-ci-demo/.env` and change `APP_PORT`.

> Membership in the `docker` group is root-equivalent. Use a server dedicated to this demo.

**On AWS EC2:**
- **Security group:** allow inbound **80** (HTTP) and **22** (SSH). GitHub's runners use many changing IP addresses, so SSH must be open to `0.0.0.0/0`. That's acceptable because login is by key only, which is the EC2 default.
- **Elastic IP:** attach one so the address and `DEPLOY_HOST` don't change when the instance stops and starts.

### 2. Create an SSH key for GitHub Actions

GitHub Actions gets its own key, separate from your EC2 `.pem` key, so you can revoke it without losing your own access. Servers that allow key-only login, like EC2, reject `ssh-copy-id deploy@…` because the new user has no password. Install the key through your existing login instead.

On your own computer, using Linux, macOS or Windows PowerShell:

```sh
# 1. Create the key pair (deploy_key = private, deploy_key.pub = public)
ssh-keygen -t ed25519 -N "" -C "github-actions-deploy" -f deploy_key

# 2. Authorize it for the deploy user, logging in with your existing EC2 key
cat deploy_key.pub | ssh -i my-ec2-key.pem ubuntu@YOUR_SERVER_IP "sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh && sudo tee -a /home/deploy/.ssh/authorized_keys > /dev/null && sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys && sudo chmod 600 /home/deploy/.ssh/authorized_keys"

# 3. Check that it works: this should print Docker's container list
ssh -i deploy_key deploy@YOUR_SERVER_IP docker ps

# 4. Get the server's host key, for DEPLOY_KNOWN_HOSTS
ssh-keyscan -p 22 YOUR_SERVER_IP
```

Replace `my-ec2-key.pem` with your key pair file, and `ubuntu` with `ec2-user` on Amazon Linux.

Check the `ssh-keyscan` output against the fingerprint on the server (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`). Delete `deploy_key` from your computer after saving it in GitHub.

### 3. Replace the placeholders in GitHub

Go to **Settings › Environments › production**:

| Kind     | Name                 | Placeholder                       | Replace with                                    |
| -------- | -------------------- | --------------------------------- | ----------------------------------------------- |
| Variable | `DEPLOY_HOST`        | `CHANGE_ME_SERVER_IP_OR_HOSTNAME` | Server IP or hostname                           |
| Variable | `DEPLOY_USER`        | `CHANGE_ME_SSH_USER`              | `deploy`                                        |
| Variable | `DEPLOY_PORT`        | `22`                              | SSH port                                        |
| Variable | `DEPLOY_PATH`        | `/opt/web-app-ci-demo`            | App folder on the server                        |
| Variable | `APP_URL`            | *(not set, optional)*             | Public URL, e.g. `http://203.0.113.10`; checked after each deploy |
| Secret   | `DEPLOY_SSH_KEY`     | `CHANGE_ME`                       | Full contents of the private `deploy_key` file  |
| Secret   | `DEPLOY_KNOWN_HOSTS` | `CHANGE_ME`                       | Output of `ssh-keyscan`                         |

Then go to **Settings › Secrets and variables › Actions › Variables** and set **`DEPLOY_ENABLED`** to `true`. Push any change, or re-run the latest run, and it deploys.

Optional: add **Required reviewers** to the `production` environment so each deploy waits for a click of approval. This is a good way to show the difference between continuous *delivery* and continuous *deployment*.
