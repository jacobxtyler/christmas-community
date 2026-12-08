# Christmas Community

[![Image](https://img.shields.io/badge/Image-ghcr.io-2496ED?style=for-the-badge&logo=docker)](https://github.com/jacobxtyler/christmas-community/pkgs/container/christmas-community)
![Version](https://img.shields.io/github/v/tag/jacobxtyler/christmas-community?filter=v*-*&sort=semver&include_prereleases&color=orange&label=Version&style=for-the-badge)
![Language](https://img.shields.io/badge/Language-JavaScript-DDA000?style=for-the-badge)
![Runtime](https://img.shields.io/badge/Runtime-Node.JS-68A063?style=for-the-badge)
[![Discord](https://img.shields.io/discord/1323726693373837363?style=for-the-badge&logo=discord&label=Discord)](https://discord.gg/Dxjh68gFzV)

Web app for your family's Christmas shopping

## Purpose

To create a simple place for your entire family to use to find gifts that people want, and to avoid double-gifting.

## About this fork

This is a fork of [Wingysam/Christmas-Community](https://github.com/Wingysam/Christmas-Community), based on upstream `v1.42.1`. It adds the features and hardening below. Upstream's no-AI policy (see [AI](#ai)) does not apply to this fork: parts of it were written with LLM assistance.

### Features

- **Invited single sign-on (OIDC).** Admins can set a sign-in email on a new or existing user. On first sign-in the OIDC provider must return that email as verified, and the account then links to the provider identity. The `OIDC_USERINFO_URL` option supports providers that omit email claims from the ID token. See [Adding users with single sign-on](#adding-users-with-single-sign-on).
- **Fixed session expiry.** `SESSION_MAX_AGE` is now a fixed deadline from sign-in, not an idle timeout that renews on use. Sessions created before this change need a fresh sign-in.
- **Profile picture management.** Users can upload or remove their own picture, and admins can do so for any user. Google sign-in can import the Google photo. See [Profile Pictures](#profile-pictures).
- **Navbar user menu** opens on click and tap, so it works on touch devices.
- **My Pledges page.** The user menu links to `/pledges`, which lists every item you have pledged, grouped by whose list it is on. A **Purchased** checkbox tracks what you have already bought, with an "X of Y purchased" summary. The list owner never sees pledge or purchased status. If an item you pledged is removed from someone's list, it stays on your page as "Removed from list" until you dismiss it. Unpledging an item you marked purchased asks for confirmation. Guest users do not have this page.
- **Dark mode**, on by default. The sun/moon button in the navbar switches between dark and light, and the browser remembers the choice.

### Security hardening

- Rate limiting on the login, logout, OIDC, API, wishlist, pledges, profile, and admin settings routes (`RATE_LIMIT_MAX`, default 300 requests per 15 minutes per IP).
- Dependency fixes: `express` 4.22.3, `marked` 18, and the `child-process-promise` package replaced with Node's built-in `child_process`. The Docker base image is updated (`node:24.23.0-alpine`).
- **The Docker image has no npm at runtime.** npm is removed after the build because its bundled packages lag behind security fixes. As a result, the container no longer auto-updates the `get-product-name` scraper every hour (`UPDATE_GPD` is fixed to `false`, and setting it to `true` has no effect). Scraper updates ship in new image releases instead. To get a newer scraper, pull the latest image.
- A CI pipeline with dependency audit, tests, Docker build, and Trivy image scanning, plus Dependabot. See [docs/security-pipeline.md](docs/security-pipeline.md).

### Build and release

- Images publish to **GHCR** (`ghcr.io/jacobxtyler/christmas-community`) from a `v*` tag, not to Docker Hub. The [Docker](#docker) and [Docker Compose](#docker-compose) examples below and `docker-compose.yml` use this image. `docker-compose.debug.yml` builds from source instead.
- The admin update notice checks this fork's `package.json`, not upstream's, so it appears once this fork merges a newer upstream release.
- Fork versions are `v<upstream version>-N`, for example `v1.42.1-1`. N resets to 1 after merging a new upstream release.
- `npm run verify` runs the full local checks, and a `pre-push` hook runs quick ones. `AGENTS.md` holds the contributor and agent rules.

## [Discord Server](https://discord.gg/Dxjh68gFzV)

To discuss the use and development of Christmas Community, you can join the Discord server at [discord.gg/Dxjh68gFzV](https://discord.gg/Dxjh68gFzV). This is also a good place to get announcements of new updates.

## Screenshots

![Screenshot](screenshots/main.png)
![Screenshot](screenshots/list.png)
![Screenshot](screenshots/link-not-required.png)
![Screenshot](screenshots/name-from-link.png)

## AI

I consider myself an "agentic engineer". However, some of my projects have no LLM involvement to keep my pure software skills sharp. This project was built without AI and is maintained using only human-written code. Please do not submit LLM-generated pull requests.

One exception: you may use LLMs/other ML tools to generate translations into your own language, provided you understand the results and have verified they are correct from the language perspective. No need to worry too much about the code syntax, I'll fix any JS problems once you post your translation PR.

Aside from PRs, if English isn't your native language, you may translate issue descriptions with AI translation tools.

## Root URL

If you want put Christmas Community on a subdirectory, such as `/christmas-community`, set `ROOT_URL` to that path. For legacy reasons, `ROOT_PATH` also does this. `ROOT_URL` takes precedence over `ROOT_PATH`.

## Docker

```
docker run --detach --name christmas-community -p 80:80 -v ./data:/data --restart always ghcr.io/jacobxtyler/christmas-community
```

## Docker Compose

```yml
---
services:
  christmas-community:
    image: ghcr.io/jacobxtyler/christmas-community
    volumes:
      - ./data:/data
    ports:
      # If you want to go to localhost:8080 to access Christmas Community,
      # use - 8080:80 instead of
      - 80:80
    environment:
      # Table mode, set to 'false' to revert to box mode
      TABLE: 'true'
      # Single list mode
      # (for weddings, birthdays, etc. only the admin account's list is accessible)
      # Set to 'true' to enable
      SINGLE_LIST: 'false'
      # Fixed sign-in duration in milliseconds. Defaults to one week.
      SESSION_MAX_AGE: '604800000'
      # Some websites (like walmart) send headers that are larger than 8MB in
      # length. If issues are encountered, set the node.js limit to a higher
      # number than 8192
      #NODE_OPTIONS: "--max-http-header-size=32768"
    restart: always
```

## Unraid

Unraid users can install Christmas Community by searching for "Christmas Community" in the Community Apps store and installing it from grtgbln's repository. Note that this is an unofficial distribution not controlled by the maintainer of Christmas Community.

## Install

```sh
git clone https://github.com/jacobxtyler/christmas-community
cd christmas-community
npm install
npm run build
```

## Configuration

Add environment variables with a .env. Example:

```sh
## Core Settings
# Where to store databases, can be a CouchDB compatible server or directory.
DB_PREFIX=dbs/
# Location of DB log file (if needed for debugging).
DB_LOG_FILE=/dev/null
# Where to send someone if they need to log in
DEFAULT_FAILURE_REDIRECT=/login
# Port to listen on
PORT=80
# Expose the internal PouchDB with CouchDB API and Fauxton browser. Mostly used for debugging. Leave empty to disable.
DB_EXPOSE_PORT=
# Proxy to send item data requests to. Leave empty to disable.
PROXY_SERVER=
# Secret string to store session cookies with. Automatically generated if not provided.
SECRET=
# Fixed sign-in duration in milliseconds. Defaults to one week.
SESSION_MAX_AGE=604800000
# The name of the site in the <title> and navigation bar
SITE_TITLE=Christmas Community
# Used when shared to home screen
SHORT_TITLE=Christmas
# The root URL for forms, CSS, and a small amount of JS. Useful when proxying or using SSO.
# If not using SSO, this can be a relative path.
ROOT_URL=/
# Where to trust the X-Forwarded-For header from. Defaults to "loopback". Useful for proxying to docker.
TRUST_PROXY=loopback
# Max requests per client IP per 15 minutes to the login, OIDC, API, wishlist, pledges, profile, and admin settings routes
RATE_LIMIT_MAX=300
# Any theme from https://jenil.github.io/bulmaswatch
BULMASWATCH=default
# Set to false to disable update notices (admins see one when this fork's master has a newer upstream version)
UPDATE_CHECK=true
# Set to false to disable the profile pictures feature
PFP=true
# Language of the interface, options listed in `languages` directory
LANGUAGE=en-US
# Password to enter guest mode,
# e.g. https://wishes.example.com?pw=ReplaceWithYourGuestPassword
# GUEST_PASSWORD=ReplaceWithYourGuestPassword

## Wishlist Settings
# Set to true to not allow users to have their own lists. You may want this for a birthday or wedding.
SINGLE_LIST=false
# Set to false to allow viewing wishlists without logging in
LISTS_PUBLIC=false
# Defaults to true. Set to false for legacy cards view.
TABLE=true
# Allow Markdown in item notes. Does not work with TABLE=false. Defaults to false.
MARKDOWN=false

## Custom HTML Snippets
# These are inserted into specific locations in the relevant page
# HTML is not escaped. Don't put untrusted data here.
# CUSTOM_HTML_LOGIN=<p style="margin-top: 1em;">Some custom text for the Login page</p>
# CUSTOM_HTML_WISHLISTS=

# Custom CSS stylesheet
# If you wish to include a custom stylesheet you can add the filename in the variable here.
# Remember to add the stylesheet to the filesystem at `static/css/custom.css`. In docker, mount `/usr/src/app/src/static/css/custom.css`.
# CUSTOM_CSS=custom.css

## Google Client Details
# You can configure single sign-on to your Christmas Community instance using Google accounts. Read this guide for details of what to configure on the Google side: https://developers.google.com/identity/openid-connect/openid-connect
# Once you've created a client ID and secret in your Google project use the below environment variables to enable SSO

# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=

## OIDC Provider Details
# You can configure single sign-on to your Christmas Community instance using any OIDC provider.
# Once you've created a client ID and secret in your authentication provider use the below environment variables to enable single sign on.
# The values specified below are the defaults
# OIDC_CLIENT_ID=
# OIDC_CLIENT_SECRET=
# OIDC_AUTHORIZATION_URL=https://accounts.google.com/o/oauth2/auth
# OIDC_TOKEN_URL=https://oauth2.googleapis.com/token
# OIDC_USERINFO_URL=  # Optional when email claims are in the ID token
# OIDC_ISSUER=https://accounts.google.com
# OIDC_PROVIDER_NAME=Google
# OIDC_AUTO_CREATE_USER=false


# Profile picture upload max size in MB
UPLOAD_PFP_MAX_SIZE=5
```

The session timer starts at sign-in and keeps the same deadline during use. Sessions created before fixed timeouts were introduced require a fresh sign-in.

## Profile Pictures

In **My Profile**, upload a PNG or JPEG, or select **Remove profile picture** to return to a default snowman. In **Admin Settings → Edit User**, admins can upload, replace, or remove the selected user’s picture. Set `PFP=false` to disable profile pictures.

To replace the default snowman profile pictures, replace the files in `src/static/img/default-pfps`. In docker, mount `/usr/src/app/src/static/img/default-pfps`.

## Startup

```sh
npm start
```

`npm start` runs the compiled code in `built/`, so run `npm run build` again after changing the source. For development, `npm run dev` rebuilds and restarts on changes.

## Setup

Visit `/` on the HTTP server to add an admin account.

### Adding users with single sign-on

In **Admin Settings → Add user**, enter a username and the email address the person uses with your configured OIDC provider. On their first sign-in, the provider must return that email with `email_verified` set to `true` in the ID token or in a UserInfo response for the same subject. Email matching ignores case and surrounding whitespace. The person receives the existing wishlist and permissions for that username. Subsequent sign-ins use the linked provider identity even if the email changes.

For an existing account, open **Admin Settings → Edit User** and set its **Sign-in email**. You can change or clear the email until the account links to its provider. The user can keep signing in with their existing password.

Leave the email blank to invite someone with the usual password setup link. An invitation with an email also supports password setup. Claiming the account through OIDC retires any unused signup link. Signed-in users can still link their provider account from **Profile**. Set `OIDC_AUTO_CREATE_USER=true` only if people without invitations should also be able to create accounts through your provider.

With profile pictures enabled, Google sign-in can fill in an automatically assigned snowman. If you remove your picture, routine Google sign-ins keep the snowman you chose. To import your current Google photo at any time, select **Use Google photo** in **My Profile** and continue with your linked Google account. This uses the same Google redirect URI as sign-in.

## Adding Sites

Christmas Community gets data about products automatically with [Wingysam/get-product-data](https://github.com/Wingysam/get-product-data). Please submit pull requests for new sites or fixes for changes to existing sites!

## Groups

Christmas Community does not yet support having multiple families in one instance. This is a planned feature that will, for example, allow you to have one group for your mom's side of the family and one group for your dad's side of the family, where both groups can access your wishlist but not each others' wishlists. A fork of Christmas Community that has this feature does exist, but most likely will not receive all new features added to the main project. It was not merged into this project because the architecture of Christmas Community prevented implementing it in a maintainable way before some refactoring is done.

[Christmas-Community-Groups](https://github.com/jskiddie/Christmas-Community-Groups)

# About Developer

Hi, I'm Wingy. I made this app. My website is [samwing.dev](https://samwing.dev). Please [hire me](https://wingysam.xyz/hire).

[![ko-fi](https://www.ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/C1C2347HB)

## Collaborators

<!-- readme: collaborators -start -->
<table>
	<tbody>
		<tr>
            <td align="center">
                <a href="https://github.com/Wingysam">
                    <img src="https://avatars.githubusercontent.com/u/18403742?v=4" width="100;" alt="Wingysam"/>
                    <br />
                    <sub><b>Wingysam</b></sub>
                </a>
            </td>
		</tr>
	<tbody>
</table>
<!-- readme: collaborators -end -->

## Contributors

<!-- readme: contributors -start -->
<table>
	<tbody>
		<tr>
            <td align="center">
                <a href="https://github.com/Wingysam">
                    <img src="https://avatars.githubusercontent.com/u/18403742?v=4" width="100;" alt="Wingysam"/>
                    <br />
                    <sub><b>Wingysam</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/cj13579">
                    <img src="https://avatars.githubusercontent.com/u/1965454?v=4" width="100;" alt="cj13579"/>
                    <br />
                    <sub><b>cj13579</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/PeteS4">
                    <img src="https://avatars.githubusercontent.com/u/6705244?v=4" width="100;" alt="PeteS4"/>
                    <br />
                    <sub><b>PeteS4</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/JadElClemens">
                    <img src="https://avatars.githubusercontent.com/u/11086175?v=4" width="100;" alt="JadElClemens"/>
                    <br />
                    <sub><b>JadElClemens</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/frostyfrog">
                    <img src="https://avatars.githubusercontent.com/u/209002143?v=4" width="100;" alt="frostyfrog"/>
                    <br />
                    <sub><b>frostyfrog</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/jskiddie">
                    <img src="https://avatars.githubusercontent.com/u/153759737?v=4" width="100;" alt="jskiddie"/>
                    <br />
                    <sub><b>jskiddie</b></sub>
                </a>
            </td>
		</tr>
		<tr>
            <td align="center">
                <a href="https://github.com/Laeborg">
                    <img src="https://avatars.githubusercontent.com/u/4494264?v=4" width="100;" alt="Laeborg"/>
                    <br />
                    <sub><b>Laeborg</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/LarsStegman">
                    <img src="https://avatars.githubusercontent.com/u/9332816?v=4" width="100;" alt="LarsStegman"/>
                    <br />
                    <sub><b>LarsStegman</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/Nespouique">
                    <img src="https://avatars.githubusercontent.com/u/18187969?v=4" width="100;" alt="Nespouique"/>
                    <br />
                    <sub><b>Nespouique</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/billboq">
                    <img src="https://avatars.githubusercontent.com/u/139264339?v=4" width="100;" alt="billboq"/>
                    <br />
                    <sub><b>billboq</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/ghtau">
                    <img src="https://avatars.githubusercontent.com/u/92292040?v=4" width="100;" alt="ghtau"/>
                    <br />
                    <sub><b>ghtau</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/bsiddans">
                    <img src="https://avatars.githubusercontent.com/u/96931223?v=4" width="100;" alt="bsiddans"/>
                    <br />
                    <sub><b>bsiddans</b></sub>
                </a>
            </td>
		</tr>
		<tr>
            <td align="center">
                <a href="https://github.com/BootVirtual">
                    <img src="https://avatars.githubusercontent.com/u/64020530?v=4" width="100;" alt="BootVirtual"/>
                    <br />
                    <sub><b>BootVirtual</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/DanteMS">
                    <img src="https://avatars.githubusercontent.com/u/8601667?v=4" width="100;" alt="DanteMS"/>
                    <br />
                    <sub><b>DanteMS</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/FlatDudeInVR">
                    <img src="https://avatars.githubusercontent.com/u/1240124?v=4" width="100;" alt="FlatDudeInVR"/>
                    <br />
                    <sub><b>FlatDudeInVR</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/IvySaskia">
                    <img src="https://avatars.githubusercontent.com/u/41027286?v=4" width="100;" alt="IvySaskia"/>
                    <br />
                    <sub><b>IvySaskia</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/lint-action">
                    <img src="https://avatars.githubusercontent.com/u/59283862?v=4" width="100;" alt="lint-action"/>
                    <br />
                    <sub><b>lint-action</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/mahfuz-rahman007">
                    <img src="https://avatars.githubusercontent.com/u/76681515?v=4" width="100;" alt="mahfuz-rahman007"/>
                    <br />
                    <sub><b>mahfuz-rahman007</b></sub>
                </a>
            </td>
		</tr>
		<tr>
            <td align="center">
                <a href="https://github.com/mtrunt">
                    <img src="https://avatars.githubusercontent.com/u/1170107?v=4" width="100;" alt="mtrunt"/>
                    <br />
                    <sub><b>mtrunt</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/Na0mir">
                    <img src="https://avatars.githubusercontent.com/u/6453724?v=4" width="100;" alt="Na0mir"/>
                    <br />
                    <sub><b>Na0mir</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/ndlanier">
                    <img src="https://avatars.githubusercontent.com/u/14913926?v=4" width="100;" alt="ndlanier"/>
                    <br />
                    <sub><b>ndlanier</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/RestartFU">
                    <img src="https://avatars.githubusercontent.com/u/45609733?v=4" width="100;" alt="RestartFU"/>
                    <br />
                    <sub><b>RestartFU</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/dotromain">
                    <img src="https://avatars.githubusercontent.com/u/25564262?v=4" width="100;" alt="dotromain"/>
                    <br />
                    <sub><b>dotromain</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/RonnyAL">
                    <img src="https://avatars.githubusercontent.com/u/26335298?v=4" width="100;" alt="RonnyAL"/>
                    <br />
                    <sub><b>RonnyAL</b></sub>
                </a>
            </td>
		</tr>
		<tr>
            <td align="center">
                <a href="https://github.com/CantisW">
                    <img src="https://avatars.githubusercontent.com/u/57926741?v=4" width="100;" alt="CantisW"/>
                    <br />
                    <sub><b>CantisW</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/StS82">
                    <img src="https://avatars.githubusercontent.com/u/32516183?v=4" width="100;" alt="StS82"/>
                    <br />
                    <sub><b>StS82</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/alyoro">
                    <img src="https://avatars.githubusercontent.com/u/43644634?v=4" width="100;" alt="alyoro"/>
                    <br />
                    <sub><b>alyoro</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/toastie89">
                    <img src="https://avatars.githubusercontent.com/u/19393929?v=4" width="100;" alt="toastie89"/>
                    <br />
                    <sub><b>toastie89</b></sub>
                </a>
            </td>
            <td align="center">
                <a href="https://github.com/zethis">
                    <img src="https://avatars.githubusercontent.com/u/20169561?v=4" width="100;" alt="zethis"/>
                    <br />
                    <sub><b>zethis</b></sub>
                </a>
            </td>
		</tr>
	<tbody>
</table>
<!-- readme: contributors -end -->
