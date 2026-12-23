# Hands Up: setup and deployment

## One-time setup (about 10 minutes)

### 1. Google sign-in client

In Google Cloud (the district integrations project), go to **Google Auth Platform**:
- **Branding / Audience:** app name *Hands Up*, audience **Internal**.
- **Clients → Create client:** type **Web application**. Authorized JavaScript origins:
  - `https://csgitspace.github.io`
  - `http://localhost`
  - `http://localhost:8080`

  No redirect URIs.

The client ID goes in two places:
- `GOOGLE_CLIENT_ID` in `src/config.js` (public by design)
- the `OAUTH_CLIENT_ID` Script Property

The client secret is not used.

### 2. Apps Script properties and permissions

In the Apps Script editor for **Hands Up**, signed in as the service account that owns the script:

1. Select the function **applyLocalSetup** (in `local-setup.gs`, which is pushed by clasp but kept out of git) and click **Run**.
2. Approve the permissions: Google Sheets, and connecting to an external service (Google's sign-in check).
3. The log should end with `Setup finished` and show the staff count from the Roster Sync Staff tab. It also creates the **Hands Up Data** spreadsheet in the service account's Drive.

To set or change properties by hand: **Project Settings → Script properties**.

| Property | Value |
|---|---|
| `OAUTH_CLIENT_ID` | Client ID from step 1 |
| `ROSTER_SHEET_ID` | Roster Sync master Sheet |
| `ADMIN_EMAILS` | Comma-separated |
| `ALLOWED_DOMAIN` | `royhart.org` |
| `TEACHER_ALLOWLIST` | Optional. Staff who aren't on the Roster Sync Staff tab (aides, subs) |
| `DATA_SHEET_ID` | Set by setup |

### 2b. When permissions change

If a new version adds a permission (Phase 3 added Google Forms, for quiz import), run **setup** once more in the editor and approve the new permission **before** updating the deployment. Otherwise the live API stops answering until it is approved.

### 3. Deploy the API

```sh
clasp push --force
clasp create-version "what changed"
clasp update-deployment <deploymentId> -V <version>
```

The deployment ID is the long ID in the `/exec` URL in `src/config.js`. Updating that deployment, rather than creating a new one, keeps the URL the same. The front end and the API check `apiVersion` against each other, so deploy the API before or together with a front end that needs it.

### 4. Deploy the site

Push to `main`. GitHub Pages serves the repository root.

## Daily use

| Who | Where |
|---|---|
| Teacher (laptop) | https://csgitspace.github.io/hands-up/ → sign in → **Start session** → the control screen opens. Space = next step, H = hide names, Q = quick question. |
| Scanner (iPad) | https://csgitspace.github.io/hands-up/scan.html, added to the Home Screen. Type the 4-letter code or tap **Scan the code** and point at the QR on the teacher's screen. |
| Cards | **Print cards** on the home page (a full set of 40), or on a class page (that class's cards, or **Reprint** one student's card). Large is the default. Print at 100%, laminate matte. |
| Importing questions | In a question set: **Import questions…** → Paste, CSV file, or a Google Sheet / Form link. Share a Sheet with the service account as **Viewer**, a Form as **Editor**; turn on *Make this a quiz* in the Form so answers come across. |
| Reports | The home page's recent sessions and each class page link to a report (scores, most-missed, student grid, CSV exports). Class pages also show progress over time and cards to check. |
| Admin | Admins see an **Admin** button in the header: usage, cards to check, recent errors, and a roster check for "why can't this teacher see their sections". |
| Help | Every screen has a **Help** button (or press ?). The scanner shows a short guide the first time an iPad joins. |
| If something goes wrong | Lost connection: screens show *Reconnecting…* and catch up by themselves; the iPad keeps unsent answers. If the server loses a session mid-class, it is restored automatically. After an update, open screens say *Hands Up was updated* with a Reload button. |
| End of year | Admin → **End of school year** → *Clear student answers…* for a past year (type the confirmation). Keeps class and per-question results. |
| Classroom panel | **Open panel view** on the control screen (drag that window to the panel), or open `present.html` on the panel PC and type the code. |

## Local development

```sh
npm run dev    # http://localhost:8080, fake district data, real Apps Script code
npm test       # unit + server tests (no dependencies)
```

On localhost, the site talks to `tools/dev-server.mjs` instead of Apps Script. Sign in with the **Test sign-in** buttons. Data resets when the server restarts.
