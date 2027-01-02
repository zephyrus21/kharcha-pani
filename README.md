# Kharcha Pani

A mobile-first expense tracker for personal spending, built with Next.js (App Router), TypeScript, Tailwind, Postgres with Drizzle ORM, and Auth.js with phone-number and password sign-in. Amounts are stored as integer paise and displayed in INR.

Status: personal expenses (add, edit, delete, categories, monthly summary), sign-in, groups with invite links, group expenses with splits and balances, payments that settle up, and WhatsApp reminders are implemented. Recurring expenses are planned for a later phase. Nothing is deployed yet.

## Prerequisites

- Node.js 22.18 or newer (the tests run TypeScript directly) and pnpm
- Docker (for local Postgres), or a Neon project (see below)

## 1. Install

```bash
pnpm install
cp .env.example .env.local
```

## 2. Database

### Neon (what the app uses)

1. Create a project at neon.tech and copy its **pooled** connection string (the host contains `-pooler`).
2. Put it in `DATABASE_URL` in `.env.local`, ending in `?sslmode=verify-full`.

Migrations need the direct address, so `drizzle.config.ts` removes `-pooler` for you. On the free plan the database sleeps after about 5 minutes without use, so the first page after a break is slower.

### Local Postgres (for tests)

```bash
docker compose up -d db
docker compose exec db createdb -U kharcha kharcha_test
DATABASE_URL=postgres://kharcha:kharcha@localhost:5433/kharcha_test pnpm db:migrate
```

`pnpm test` always uses `kharcha_test`, whatever `DATABASE_URL` says, so it can't touch real data. Run the last line again after adding a migration. To run the app without Neon, use the address in `.env.example`.

### Apply migrations

```bash
pnpm db:migrate
```

Run this against whichever database `DATABASE_URL` points at. Re-run it after pulling new migrations. To create a new migration after changing `db/schema.ts`, run `pnpm db:generate`.

## 3. Auth secret and accounts

Generate the Auth.js secret and put it in `AUTH_SECRET`:

```bash
openssl rand -base64 32
```

Nothing else is needed for sign-in. There is no OAuth client and no SMS.

- **Sign up** at `/signup` with a name, an Indian mobile number and a password (8 to 128 characters). Signing up logs you in. A number is stored as `+91` followed by 10 digits, so `98765 43210`, `09876543210` and `+91 98765-43210` are the same account.
- **The number is not verified.** Nobody receives a text, so anyone with the link can sign up with any mobile number they type. That is accepted for a personal app; do not treat the number as proof of identity.
- **Guessing protection:** five wrong passwords in a row lock that account for 15 minutes. The message is always "Wrong phone number or password.", so it does not reveal whether a number has an account.
- **Change password:** Profile > **Change password**. It asks for the current one, and signs out every other device. Wrong tries count towards the same lock as logging in.
- **Forgotten password:** there is no self-service reset without SMS. Run the command below yourself; it prints a new 12-character password once, which you pass on.

```bash
pnpm reset-password "98765 43210"
```

The reset also clears any lock and signs that account out on every device. Otherwise a login lasts 30 days.

## 4. Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `AUTH_SECRET` | Auth.js session secret |
| `CRON_SECRET` | Bearer secret that lets the daily recurring-expenses job run (see section 12) |
| `ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY` | Turn on adding by voice (see section 20). Leave either out to hide the button |
| `RECURRING_ENABLED` | `true` turns on repeating expenses and their daily job. Anything else, or leaving it out, keeps them off |

`AUTH_URL` is not needed for local development. On Vercel, set `AUTH_URL` to your production origin if sign-in redirects to the wrong host.

## 5. Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server on http://localhost:3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit tests (node:test) and database tests, always on the local `kharcha_test` database |
| `pnpm db:generate` | Generate a migration from `db/schema.ts` |
| `pnpm db:migrate` | Apply migrations to `DATABASE_URL` |
| `pnpm reset-password <phone>` | Set a new random password for an account and print it once |

## 6. Deploy to Vercel (when you are ready)

1. Import the repository in Vercel.
2. Add the environment variables above for the Production environment. Use the Neon `DATABASE_URL` and your production `AUTH_URL` if needed.
3. Run the migrations against Neon once from your machine, using the same URL Vercel uses:
   ```bash
   DATABASE_URL="postgres://...neon.tech/...?sslmode=require" pnpm db:migrate
   ```
4. Use a new `AUTH_SECRET` for production, not your local one, and do not give Preview deployments the production `DATABASE_URL`.
5. In the project's Firewall settings, add a rate-limit rule per IP address on **all POST requests**. The app locks one account after five wrong passwords, but only this rule limits attempts across many accounts. A rule on `/login` alone can be bypassed.
6. Deploy, then sign up on the production site and log in once to check the session works.

Do not commit `.env.local`.

## 7. Install on your phone

The app is a PWA with a web manifest and icons, and it has no service worker, so it needs a network connection.

- **Android (Chrome):** open the site, then menu > **Install app** (or **Add to Home screen**).
- **iOS (Safari):** open the site, tap Share > **Add to Home Screen**.

It opens in standalone mode using the "Kharcha Pani" name and icon.

## 8. Groups and invite links

- **Create a group** from the Groups tab. You become its creator and first member.
- **Type:** a group is a **Trip**, a **Home** or **Other**, picked when you make it and changed in its settings (creator only). Groups made before types are Other.
- **Close a trip** (creator only) from its settings when it's over. Nobody can add, change or delete its expenses, by hand or by voice, until it is opened again. Payments still work. Once you are settled up there it moves to **Closed trips** in your list.
- **Invite people** from the group's settings. Copy the link, or tap **Share on WhatsApp** to send it with a short message.
- **Joining:** opening a link never joins anyone. The person signs in if needed, then taps **Join group**. Joining twice is harmless.
- **People without the app:** any member can add someone by name in the group's settings, then split with them and record their payments. They are stored as a `user` row with no phone or password, in that one group only, and can't sign in. When the real person opens the invite link they can tap **I'm Ravi**, and that name's expenses, payments and balance move to their account. This can't be undone, and anyone with the link can do it. It is only offered to someone who has no history in the group.
- **Share a summary** on the group's screen shows the total, who owes whom, who paid and what it was spent on, and sends it to WhatsApp as text. For a home it goes month by month, and who owes whom is still for all months together. For other groups it covers everything.
- **Turn off or replace the link** (creator only) from the settings. The old link stops working straight away, including on a join page that is already open. Use **New link** or **Create link** to make a fresh one.
- **Remove someone** (creator only) from the settings, once they are settled up. They lose access, the invite link is replaced (unless they were only added by name), and repeating expenses with them are paused. Past expenses and payments stay under their name but are locked; invite the person back to change one.
- **Group spent** on the group's screen opens to show who paid how much and what it was spent on. It counts full amounts, and leaves out payments between people.
- **Leave a group** from its settings, once you are settled up. Repeating expenses with you are paused, and the invite link stays the same. If the creator leaves, whoever with an account has been in the group longest takes over. When the last person with an account leaves, the link is turned off.
- **Hide a group** from its settings, once you are settled up. It moves to **Hidden groups** at the bottom of your list and out of **Add to**; nobody else notices. If you owe or are owed money there again, it returns to your list until that is settled.
- Links are random 32-byte tokens, stored in the `group.invite_token` column. Non-members see a group as not found.

## 9. Splits, balances and spare paise

- **Add to** on the new expense form picks Personal (the default) or one of your groups. Choose who paid and how to split: **Equally** among the ticked members, **Amounts** in rupees, or **Percent** (up to two decimals). The line under the split shows the live check, such as "Adds up to ₹1,250.50", or the reason it does not add up.
- The server recomputes every split from the submitted values, so shares shown in the browser are never trusted.
- **Spare paise:** a split is rounded down per person, then the leftover paise go one each to the largest remainders, ties broken by user ID. ₹100 split three ways is always 33.34, 33.33, 33.33, and the result does not depend on who is listed first.
- **Balances** are computed from expenses and their splits on every read; no running totals are stored. The group page shows what you are owed or owe, and the simplified payments between members (for example, "Ravi owes you ₹500.00"). Simplification pays the largest debtor to the largest creditor, so there are never more payments than members minus one.
- Your share of a group expense also counts in your monthly summary. Groups shows your net per group, and filters to what you owe or what is owed to you.
- Any member can edit or delete a group expense. The creator is kept as `created_by`.
- **Changes:** every edit and delete of a group expense is stored in `group_change`, in the same transaction, with who did it and how the expense was before. The expense shows its own changes, and **Changes** on the group's screen lists the latest 100, including deleted expenses. Deleted payments are not recorded.
- **Comments:** any member can comment on a group expense, also in a closed trip, and delete their own. They go when the expense is deleted. Nobody is notified; the group's screen shows how many there are.

## 10. Settle up and payments

- **Settle up** on a group (shown when the group has debts) records a payment: who paid, who received, the amount and the date. Each debt that involves you also has a **Settle** link that prefills that pair with the suggested amount.
- A payment counts in balances, not in spending: it changes who owes whom, but Home and the monthly summary do not change.
- Paying the suggested amounts brings the group to "All settled up". Paying more than is owed is allowed and flips who owes whom.
- Payments appear in the group's **Activity** list. Any member can delete one, and the balances change back.
- Recording a payment only records it. Nothing moves any money.

## 11. WhatsApp reminders

- On a group, each debt owed to you has a **Remind** link. It opens WhatsApp with a pre-written message (the amount, the group name and a link to the group). Nothing is sent by the server, and no phone numbers appear in the link or the page.
- For someone added by name, the message has the invite link instead, or no link while the invite link is off.
- A friend who opens the link while signed out logs in or signs up, then lands on that group.

## 12. Repeating expenses

**Off by default.** Set `RECURRING_ENABLED=true` and restart (on Vercel, redeploy) to turn them on. While off, the screens and the Repeat field are hidden, the server refuses changes, and the daily job does nothing. Existing rules are kept, and dates missed while off are added when the job next runs.

- On the add-expense screen, choose **Repeat** (weekly, monthly or yearly), and optionally an **End date**. Personal and group expenses both work.
- A repeating expense is a rule. Each due date becomes an ordinary expense with its own date, so balances and monthly totals need no special handling. Entries already created stay when a rule is edited, paused or deleted.
- Monthly and yearly rules keep their original day where the month allows it. A rule from the 31st lands on the last day of shorter months, then returns to the 31st.
- Repeats are added by a daily job at `/api/cron/recurring`. On Vercel it runs from `vercel.json`, and the request must carry `Authorization: Bearer <CRON_SECRET>`. Set `CRON_SECRET` in the project's environment variables (for example `openssl rand -base64 32`).
- The job does not run by itself on your own machine. Entries are also created whenever you save or pause a rule. To catch up locally, call the job with your secret:

  ```sh
  curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/recurring
  ```

## 13. The look and dark mode

- The look is clear glass over water. On Home the month is a glass that fills as you spend; the dashed line is your monthly budget (set it on Profile), or last month's total without one.
- Choose **Appearance** on Profile: Auto follows your phone, Light and Dark override it. The choice is stored in a `theme` cookie on this device.
- The build downloads the Anek Latin font from Google Fonts once. After that the app serves the font itself, so the phone does not contact Google.

## 14. Paying by UPI

- Add your UPI ID on Profile, by typing it or choosing a picture of your QR code. The picture is read on the phone and never uploaded; only the ID is stored.
- When you owe someone who has added theirs, Settle shows a QR code with the amount and **Copy UPI ID**. Everyone who shares a group with you can see your UPI ID.
- The app can't see UPI payments, so record the payment yourself afterwards. There is no button to open a UPI app, because some apps refuse payments to a personal ID that start from a website. On the same phone, copy the ID and paste it into the app.

## 15. Insights

- The Insights tab shows where your money goes: the total, spending over time, categories, the usual day of the week and the five biggest expenses. Group expenses count only your share.
- **Search** at the top looks through every month by note, category, group, who paid, or exact amount, whatever the filters are. Payments between people are not searched.
- **Income and savings:** the card under the total opens a screen where you add your salary once, or a one-time income. It shows what you saved in each of the last 12 months: income minus your own spending. Adding an income again under the same name from a later month is a raise; earlier months keep the old amount.
- Filter by time, by personal or one group, and by category. The filters are in the address, so Back and a refresh keep them.
- A period that is still running is compared with the same days of the one before it. The weekday chart leaves out rent and bills, and needs at least 14 days.

## 16. Home

- **Budgets to watch:** categories that have used at least 80% of their monthly budget.
- **Add again:** personal expenses you added at least twice in 60 days. One tap adds the same one for today, and **Undo** takes it back.
- **Between you and friends:** what you owe and are owed in every group, with Settle and a WhatsApp reminder.
- **A tip** appears from the 5th of the month when a category, other than rent and bills, is at least 20% and ₹200 above the same days last month.
- **Latest** shows the last five expenses and payments that involve you. **See all** opens the full list, month by month.

## 17. Categories

- **Profile, Categories and their budgets** lists your categories with this month's spending. Tap one to change its emoji, name or monthly budget, or to remove it. **Add** makes a new one.
- Categories and budgets are private to each person. In a group, others see the name and emoji of the category you used. In their totals it counts under their category with the same name, or under Other. The built-in ones are shared: everyone sees them under their own name for them.
- Insights shows every budget for this month or last month, with no place chosen. Past months are compared with today's budgets.
- **All expenses** at the bottom of Insights lists everything that matches the filters, newest first.
- A removed category still names old expenses, and repeating expenses go on using it. Adding the same name again brings it back. Other can't be removed.

## 18. Speed

- **On a phone, use the finished build**, not `pnpm dev`: `pnpm build && pnpm start`.
- Screens opened in the last 30 seconds come from the phone's memory. Saving anything clears it; someone else's change can take up to 30 seconds to appear.
- Balances and totals are never cached on the server, so they can't be out of date there.
- Most waiting is the distance to the database. `vercel.json` runs the app in Singapore (`sin1`), next to the Neon database. If you move one, move the other.
- Run Lighthouse in an Incognito window: browser extensions such as password managers slow the page and lower the score.

## 19. Quick add

- Tap **+** and type a line such as `250 chai` or `auto to office 120 yesterday`, or say it with the mic on your keyboard. It fills in the amount, category, note and date below. Correct anything, then **Save expense**.
- It reads one expense in English, by fixed rules in `lib/quick-add.ts`, on your phone and without AI. A price marked with ₹ or rs wins; otherwise the biggest number is the price.
- A note you used this month or last month gets the same category again. After that it looks for a category's name, then common words, then uses Other.

## 20. Adding by voice

- Tap the water drop above the bar, say what you spent in English, Hindi or Hinglish, then tap the drop again. Several at once is fine: `Chai 250 and auto 120 yesterday`. A clip can be up to 60 seconds.
- Clear expenses are saved straight away, with **Edit** and **Undo**. It asks when the amount is missing or more than one group fits, and never guesses an amount.
- No group or person means personal. A named group means you paid and everyone shares equally, unless you say otherwise: `Dinner 1800 in Flat, Ravi paid`. Naming only a person uses the group you share with them.
- **Payments:** `Ravi paid me back 500` is saved in the group where that money is owed. It asks when more than one group fits.
- **Corrections:** `Change yesterday's chai to 300` changes the amount, note, category or date of one expense, with **Undo**. It asks which one when several match. An expense split by exact amounts has to be opened to change its amount, and nothing can be deleted by voice.
- **Questions:** `How much on food last month?` or `How much does Ravi owe me?`. Claude only works out what you asked. The app adds up your own share and your balances itself (`lib/voice-answers.ts`), so no amounts from your account are sent.
- It needs two keys: `ELEVENLABS_API_KEY` from elevenlabs.io (Speech to Text access is enough) and `ANTHROPIC_API_KEY` from platform.claude.com. Add both to `.env.local` and to Vercel. Both services charge for use, and each person can send 50 clips a day.
- The clip and your group, member and category names go to ElevenLabs. The text and those names go to Claude. This app keeps neither the clip nor the text; what the two services keep depends on your plans with them.
- `lib/voice-ai.ts` holds the two calls and Claude's instructions. `lib/voice.ts` checks every answer like the add form does before anything is saved.
