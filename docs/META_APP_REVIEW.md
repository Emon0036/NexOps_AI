# Meta app review pack (DRAFT)

Status: **draft for the project owner.** Nothing here has been submitted to Meta, and no approval, Advanced Access or Business Verification exists. The policy texts are starting points, not legal advice. Have them reviewed before you publish them.

## 1. What the app requests, and why

| Permission                                   | Used for                                                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pages_show_list`                            | List the Pages the owner manages, so they can choose one (`/me/accounts`).                                           |
| `pages_messaging`                            | Read Page conversations into the inbox and send human-written replies (Send API).                                    |
| `pages_manage_metadata`                      | Subscribe the chosen Page to `messages` and `message_echoes` webhooks, and remove it.                                |
| `pages_read_engagement`                      | Listed by Meta's Conversations API docs as required to read Page conversations.                                      |
| Business Asset User Profile Access (feature) | Show a customer's first and last name in the inbox instead of "Messenger user" (User Profile API, name fields only). |

The feature is not a login scope; it is granted through App Review. Without it the inbox keeps "Messenger user". Nothing else is requested. Replies are written or approved by a person. The app never sends messages on its own, and replies are limited to 24 hours after the customer's latest message.

## 2. External gates (not done; owned by the project owner)

- [ ] Meta app in Live mode, with app icon, category, contact email and privacy policy URL.
- [ ] Valid OAuth Redirect URI set to the exact `META_OAUTH_REDIRECT_URI` (HTTPS in production).
- [ ] Webhook callback (`/api/v1/webhooks/meta`) on a stable HTTPS URL and verified. Verified 2026-12-12 on a development ngrok URL only; production needs its own stable URL.
- [ ] Business Verification (required for Advanced Access).
- [ ] App Review for Advanced Access to the four permissions and the Business Asset User Profile Access feature above. Without it, only people with a role on the app can connect, and only their conversations are visible.
- [ ] Data deletion: either the instructions URL (section 4) or a callback URL entered in App Settings → Basic.
- [ ] Screencast for review: owner signs in, connects with Facebook, chooses a Page, receives a test message, a human replies, and the owner disconnects. Use test accounts, and show no secrets or tokens.
- [ ] Annual Data Use Checkup once Advanced Access is granted.

Development-mode tests with app role holders do **not** demonstrate public production access.

## 3. Privacy policy (draft section: Facebook Messenger)

> When a business owner connects a Facebook Page to NexOps AI, we receive from Meta the Page's ID and name, and an access token for the Page. We store the token encrypted, and use it only to show that Page's Messenger conversations to the business's authorized team members, to send replies they write, and to receive new messages. For each conversation we store the customer's Page-scoped ID, the display name Meta provides, message text, and timestamps. We do not sell this data, use it for advertising, or share it with other businesses. Messages are visible only to members of the business that connected the Page, according to their role. If AI reply suggestions are enabled, the relevant conversation text is sent to our AI provider to draft a suggestion; a person must approve every reply. You can disconnect a Page at any time from Integrations. This deletes the stored access token and stops new messages. To have conversation history deleted, see "Deleting your data".

## 4. Data deletion instructions (draft)

> **Deleting your data.** _Business owners:_ disconnect the Page in NexOps AI under Integrations → Facebook Messenger. This removes the access token and the webhook subscription immediately. To delete the stored conversation history as well, email [support address] from the account that owns the business. We delete it within 30 days and confirm by email. You can also remove NexOps AI from Facebook under Settings → Business Integrations. _Customers who messaged a business:_ contact that business, or email [support address] with the Page name and the date of your conversation. We delete the matching conversation within 30 days.

### Why a deletion callback is not implemented yet

Meta's data deletion callback sends a `signed_request` (HMAC-SHA256 with the app secret) containing the **app-scoped user ID** of the person who removed the app. NexOps AI stores Page-scoped customer IDs and Page tokens, but never app-scoped user IDs, so a callback could not reliably find that person's data. Until the app records the app-scoped ID of the Facebook user who connected a Page, use the instructions URL above. The callback design, when needed:

1. Public `POST` route (added to `PUBLIC_ROUTES`, CSRF-exempt, signature-authenticated like the webhook). Parse `signed_request`, base64url-decode it, and verify the HMAC with `timingSafeEqual`. Reject algorithms other than `HMAC-SHA256`, and expired requests.
2. Durably record a deletion request with a random confirmation code, then respond `{url, confirmation_code}`. The URL is a status page showing only the code's status.
3. A worker disconnects the channels linked to that app-scoped user, deletes their conversations and contacts, audits the action, and marks the request done.

## 5. Retention

| Data                                    | Kept                                                                 | Removed                                                                      |
| --------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Page access token                       | Encrypted while the channel is connected or invalid                  | Erased on disconnect (database CHECK enforces it)                            |
| Owner's Facebook user token             | Never stored; held in memory during the callback only                | —                                                                            |
| OAuth flow Page list (with Page tokens) | Encrypted, at most 10 minutes, while the owner chooses               | Scrubbed on completion, decline, failure or expiry; rows deleted after 1 day |
| Webhook queue payload                   | Until processed                                                      | Message and contact fields cleared at terminal state                         |
| Conversations, contacts, messages       | Until the business asks for deletion (history kept after disconnect) | On a deletion request (manual process above)                                 |
| Audit log                               | Retained; contains no tokens or message text                         | —                                                                            |
