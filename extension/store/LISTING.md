# Chrome Web Store listing

Everything to paste into the developer dashboard. Nothing has been submitted.

## Before submitting

1. Deploy the site with migration 0025 applied, so the API and the `/privacy` page are live.
2. If the site has moved to its own domain, update `SITE` in `library.js` and `host_permissions` in `manifest.json`.
3. Run `npm run package-extension` and upload `build/prompt-library-extension.zip`.
4. Load the extension and insert a prompt in ChatGPT, Claude and Gemini. It has been tested with the kinds of editor they use, not on the sites themselves.
5. Check the screenshot still matches the extension.

## Store listing tab

- **Name:** Prompt Library
- **Summary:** taken from the manifest
- **Category:** Productivity (Workflow & Planning)
- **Language:** English
- **Description:**

> Use your Prompt Library on any page.
>
> Click the icon or press Ctrl+Shift+L, search your saved prompts and unlocked packs, fill in the blanks, and insert the finished prompt into the text box you were typing in. It works on most sites with a text box, including AI chats and email.
>
> You need a Prompt Library account. Create an access token in Settings and paste it into the extension once. You can revoke it at any time.
>
> The extension only touches a page when you choose "Insert into page". It doesn't read your pages or your browsing history.

- **Images** (in this folder): `screenshot-1280x800.png`, `promo-440x280.png`. The 128×128 icon is in the zip.

## Privacy tab

- **Single purpose:** Search the user's own Prompt Library and insert a chosen prompt into the current page.
- **activeTab:** Gives access to the current tab only when the user opens the extension, so the prompt they choose can be inserted there.
- **scripting:** Runs one short function in the current tab, when the user chooses "Insert into page", to put the prompt into the focused text box.
- **storage:** Saves the user's access token on their device so they don't have to paste it every time.
- **Host permission (the Prompt Library site):** Searches and loads the user's prompts from their account.
- **Remote code:** No, I am not using remote code.
- **Data collected:** Authentication information (the access token) and User activity (which prompt was inserted or copied, and when). Tick "Website content" only if the reviewer asks: page content isn't read or sent.
- **Certify** all three data-use statements: data isn't sold, isn't used for unrelated purposes, and isn't used for credit decisions.
- **Privacy policy URL:** `https://prompt-library-beta-topaz.vercel.app/privacy`

## Test instructions for the reviewer

Create a separate reviewer account with a few prompts and an access token, and paste the token into the dashboard's test instructions. Never put it in this file: the repository is public.
