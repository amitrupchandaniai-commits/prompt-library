import type { Metadata } from "next"

export const metadata: Metadata = { title: "Privacy policy for the Prompt Library extension" }

// Public: the Chrome Web Store listing links here. Keep it in step with what
// extension/ does and with extension/store/LISTING.md.
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Privacy policy: Prompt Library for Chrome</h1>
      <p className="text-muted-foreground">Last updated 16 December 2026</p>
      <p>This policy covers the Prompt Library extension for Chrome.</p>

      <h2 className="pt-2 text-lg font-semibold">What the extension handles</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>Your access token.</strong> It&apos;s stored in Chrome on your device and sent only to Prompt Library,
          to show that requests come from you. Choosing Disconnect deletes it from the device.
        </li>
        <li>
          <strong>Your searches.</strong> The words you type in the search box are sent to Prompt Library to find
          matching prompts.
        </li>
        <li>
          <strong>The values you fill in.</strong> These stay on your device. The finished prompt goes only into the page
          where you insert it, or to your clipboard.
        </li>
        <li>
          <strong>Which prompts you use.</strong> When you insert or copy a prompt, Prompt Library records which prompt and
          when, so it can show how often each one is used. It doesn&apos;t record the page or the finished text.
        </li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">What it doesn&apos;t do</h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>It doesn&apos;t read, collect or send the content of the pages you visit, or your browsing history.</li>
        <li>It only touches a page when you choose &quot;Insert into page&quot;, to find the text box and add the prompt.</li>
        <li>It has no ads or analytics, and your data isn&apos;t sold or shared with anyone.</li>
      </ul>

      <h2 className="pt-2 text-lg font-semibold">What Prompt Library keeps</h2>
      <p>
        Prompt Library stores your prompts, a one-way hash of your token, and when the token was last used. You can revoke
        a token at any time in Settings, and it stops working straight away.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Limited use</h2>
      <p>
        The extension&apos;s use of information follows the Chrome Web Store User Data Policy, including the Limited Use
        requirements.
      </p>

      <h2 className="pt-2 text-lg font-semibold">Questions</h2>
      <p>Use the Support tab on the extension&apos;s Chrome Web Store page.</p>
    </main>
  )
}
