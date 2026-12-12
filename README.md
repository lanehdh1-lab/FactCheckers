# Provenance

A small program that checks a claim against primary sources and shows exactly what it found.

- **Science questions:** searches PubMed and Europe PMC, drops preprints, editorials, letters and retracted papers, and checks every record shown against Crossref (which carries Retraction Watch data).
- **Federal rule questions:** searches the Federal Register and the eCFR, and labels final rules, proposed rules and notices so a proposal is never shown as law.
- **Optional model:** if you connect one, it writes a short summary. Every statement must quote a retrieved record word for word, and every number must appear in that record. Anything that fails is dropped and listed.

It runs on your own computer and opens in your browser, or it can be put online (see below) and installed on a phone. Nothing is saved and no account is needed to use it on your own computer.

## Start it

1. Install Node.js (the LTS version) from https://nodejs.org
2. Unzip this folder.
3. Double-click `start.bat` (Windows) or `start.command` (Mac). On Linux run `./start.sh`.
   Or, in a terminal inside the folder: `node server.js` and open http://127.0.0.1:3000

No `npm install` is needed. There are no packages.

## First run: check the live connections

I could not reach these services from where I built this, so the connectors follow each service's published format and are tested only against hand-written stand-ins. Run this once:

```
npm run check-apis
```

It calls each service once and checks the reply has what the program reads. It includes a known retracted paper to confirm the retraction check really catches it. If any line says FAIL, send me that line and it can be fixed. Until the retraction line passes, do not rely on the "No retraction found" label.

## Optional settings

Copy `.env.example` to `.env`. Everything is optional.

- `CONTACT_EMAIL`: sent to Crossref and NCBI as a courtesy.
- `NCBI_API_KEY`: a free PubMed key for faster searching.
- `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`: any OpenAI-compatible chat service (Qwen on Alibaba Cloud, OpenRouter, a local Ollama, and so on). Without these the site still works and lists the evidence without a written summary.

`.env` stays on your computer. Keys are never sent to the browser or into results. Do not paste it into chat or upload it anywhere.

## Tests

```
npm test
```

42 tests cover: invented citations are rejected, a retracted paper cannot support a claim (including when only Crossref knows), preprints are removed, proposed rules are labeled, a service outage is shown on the page, an empty search says "Not verified", keys never reach a reply, files outside `public/` cannot be read, searches are rate limited per visitor, the access code is required when set, a public copy with a model key and no code refuses to start, and the phone-install files are served correctly.

`npm run demo` starts the site on invented test data (clearly labeled) so you can see the layout without internet.

## Limits

- Only abstracts are read, never full texts. Because of that, confidence never reads "High".
- "Journal peer review supported" means PubMed lists the journal as indexed for MEDLINE. It does not confirm how one article was reviewed.
- Contrary evidence is only looked for through the searches the page lists.
- The United States Code, court decisions and state law are not searched. Links are provided.
- Not connected yet: DOAJ, ERIC, NASA ADS, ClinicalTrials.gov, Semantic Scholar, OpenAlex, GovInfo API.
- A claim that is not scientific or legal (opinion, news) will return little. That is intended.

## Put it online and install it on your phone

Live searching needs a small server, so this cannot be a plain web page. A free hosting service runs the server for you. These steps use Render. Check its current free-plan terms first: at the time of writing, a free service goes to sleep after 15 minutes without visitors and takes about a minute to wake, and free hours are limited each month.

1. Make a free account at https://github.com and create a new **private** repository.
2. Click **uploading an existing file** and drag in everything from this folder. `.env` must NOT be uploaded (it is excluded by `.gitignore`, but check the file list before you commit).
3. Make a free account at https://render.com. Choose **New > Blueprint**, connect the repository, and approve.
4. When it asks for `ACCESS_CODE`, type a long phrase of 12 or more characters. Visitors must enter it before they can search. Fill in `CONTACT_EMAIL` with your email.
5. Wait for the first deploy to finish, then open the address Render shows (it ends in `.onrender.com`).
6. Optional model summary: in the Render dashboard open the service, go to **Environment**, and add `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`. The program refuses to start with a model key and no `ACCESS_CODE`, so strangers cannot spend your credit. Set a spending limit with your model provider as well.

**On the phone**

- Android (Chrome): open the address, then menu > **Install app** (or **Add to Home screen**).
- iPhone (Safari): open the address, tap **Share**, then **Add to Home Screen**.

Chrome offers install after you have used the page for a short time. The app opens in its own window with the Provenance icon. It needs an internet connection to search.

**At work**

- Your work network may block `onrender.com` or the research sites. If the page will not load, try the phone on mobile data.
- Use only test questions. Anything typed is sent to public research services and, if enabled, your model provider. Do not enter confidential or personal information.
- If you share the address, share the access code separately.

**What the hosting settings do**

- `HOST=0.0.0.0` lets other devices reach the server. `TRUST_PROXY=1` makes the rate limit count each visitor separately behind Render's proxy. Both are already set in `render.yaml`.
- Wrong access codes count against the rate limit (8 tries a minute per visitor).
- Without a hosting account you can instead keep the program running on a computer at home and reach it with a tunnel service, but that is less simple than the steps above.

## Making it a desktop or store app later

The same page already installs as a phone app. A desktop wrapper (Electron or Tauri) or a store listing can load the same server unchanged.
