# Texting from the school's existing number: Twilio Hosted SMS and US A2P 10DLC registration

Research for issue #82 (part of #80). Date read: 2026-12-11. All sources were read on that date. Each source's own "last updated" date is in the Sources table at the end, and the text flags any source that looks stale.

## Summary

- **Registration is required even for one-to-one replies.** Twilio says "Carriers in the US consider all Twilio traffic to be A2P". Any SMS to US numbers from a Twilio-routed 10-digit number needs an approved 10DLC brand and campaign. Twilio blocks unregistered 10DLC sends with error 30034. [S1][S2]
- **Hosted SMS handles text only and leaves calls alone.** Twilio's FAQ says hosting "does not affect your voice capabilities of the number". Landline and other non-mobile US/Canada numbers qualify, and so do toll-free numbers. Mobile numbers do not. A number that already has texting at its current provider cannot be hosted until that texting is removed, so the school would lose any texting its current provider offers on that number. [S3][S20]
- **Hosted SMS may not be open to new customers yet.** The hosted-numbers FAQ says the API "is in development and not intended for use by new customers", and the quickstart calls it "Developer Preview". Two help articles updated today describe a "Host numbers" tab in the Console. The first concrete step is to email hostedsms@twilio.com and confirm a new account can host a number. [S3][S5][S6][S7]
- **Which brand to register depends on whether the school has an EIN.** With an EIN it must register a Low-Volume Standard (LVS) brand ($4.50 one-time). Without one (owner files with their SSN) it registers a Sole Proprietor brand ($4.50, one campaign, one number, OTP to the owner's personal mobile). A full Standard brand ($46, includes secondary vetting) is not needed at a few hundred messages a month. [S8][S9][S10]
- **Recommended campaign: Low Volume Mixed** ($15 one-time vetting plus $1.50/month) under an LVS brand. It covers customer-care replies plus trial-class and private-lesson details. Customer Care is the single-use-case alternative at $10/month. A Sole Proprietor brand can only use the Sole Proprietor use case ($2/month). Marketing must stay out: promotional texts need express written consent. [S8][S11][S12][S13]
- **Running cost is small.** Messaging comes to about $7-12/month at 300-500 messages each way, plus $0.50/month for a bring-your-own (presumably hosted) number and $1.50-10/month for the campaign. One-time cost is about $19.50 (LVS or Sole Prop) or $61 (Standard), and the $15 vetting fee is non-refundable. [S8][S14]
- **Timeline is roughly 1-3 weeks if nothing is rejected.**
  - Customer Profile: 72+ hours, but the next step can start in parallel.
  - Brand: minutes to 24 hours. Manual review takes 7+ business days.
  - Campaign vetting: up to 5 business days, or 5-10 days for Sole Prop.
  - Hosting: up to 1 business day after the LoA is signed, or up to 3 for toll-free.
  - Number registration: minutes, up to 24 hours. [S3][S9][S15][S16][S17]
- **The website is the item most likely to block approval, and this project can build it now.**
  - The school needs a live website for the business.
  - It needs a privacy policy that says SMS opt-in data is not shared for marketing.
  - It needs SMS terms with the required disclosures.
  - The opt-in form needs an unchecked SMS consent checkbox.
  - All of these must be in place before the campaign is submitted, and none of them depends on knowing the phone provider. [S12][S18][S19]

---

## 1. Twilio Hosted SMS

### What it is, and its effect on calls and on the current provider's texting

- A hosted number "provides a method for customers to use Twilio's Programmable Messaging, Functions, and Studio products to send and receive messages on voice-enabled numbers they already own". [S3]
- **Voice:** "No, Hosted Number does not affect your voice capabilities of the number. Hosted Number only registers the number for messaging to route in and out of Twilio's platform." [S3] The quickstart adds: "The voice traffic will remain with the current voice provider." [S5]
- **The current provider's texting:**
  - Eligibility depends on "the number's country of origin and if the number is currently messaging enabled."
  - "A number that is already marked as `messaging-enabled` with its current provider cannot be used for Hosted SMS on Twilio."
  - "The number is already enabled for messaging by another provider" is a listed `action-required` failure. [S3]
  - The order API page: a new order can be created "once SMS registration has been deactivated on the phone number". "The Hosted Number Order will keep failing if SMS enablement is not removed from the number." [S20]
  - In practice: if the school's provider (a VoIP or business-phone service, for example) already texts on this number, the owner must ask that provider to turn texting off before hosting. After hosting, all texts route through Twilio, so texting through the old provider's app stops. Twilio does not say how to get a given provider to release SMS; that is a question for the provider.
- **Porting vs hosting:** Twilio's porting page lists hosting as "Managed by current provider" for compliance and says hosting does not include Twilio Voice. It also states "A2P 10DLC registration is required for numbers used to send SMS or MMS messages to the US." [S21] I read "managed by current provider" as the voice-side relationship. Twilio's 10DLC number-registration article explicitly covers adding a hosted number to a campaign (next paragraph), so 10DLC registration through Twilio does apply to a hosted number.
- **Adding to a campaign:** "If using Ported or Hosted numbers, make sure your numbers are fully provisioned (e.g. the Hosted/Ported order is complete) before adding them to your Campaign/Messaging Service." [S16] The FAQ confirms "Hosted SMS works with Co-Pilot/Messaging Service" (Messaging Services are what campaigns attach to). [S3]
- **Later full port:** if the school later wants to port the number to Twilio for voice too, a new port request creates a new phone number SID, and SMS settings must be reconfigured on it. [S3]

### Supported number types and carriers

| Number type | Hostable? | Source and caveat |
|---|---|---|
| Landline (US/Canada) | Yes | "If a number is not of type `mobile`, then the number is eligible to be Hosted for SMS." The eligible example in the FAQ is a `landline`. [S3] The quickstart names "US & Canada landline and toll-free numbers that are not currently enabled for messaging". [S5] |
| VoIP | Probably, but not guaranteed | VoIP is not excluded by type. However, the FAQ's ineligible example is a `voip` number, and that example is a Twilio-owned number. [S3] The Eligibility API has reasons including `carrier-ineligible` and `numbers-provider-does-not-allow-twilio-to-host-it`, so some providers can refuse. [S22] Confirm per number. |
| Mobile (cell carrier) | No | "Mobile numbers are not supported." [S3] The only Twilio route for a mobile number would be a full port (moves voice too), which the owner ruled out. |
| Toll-free | Yes | "For toll-free numbers, if type is `null`, generally, the number is eligible." Toll-free can take up to 3 business days. If the RespOrg accepts Twilio's request, that speeds it up. [S3][S23] Toll-free uses **Toll-Free Verification** instead of 10DLC brand/campaign: about 3-5 business days, and Twilio verification is still required even if the number was verified with a previous provider. [S24][S25] |
| Number already on another Twilio account for voice | No | [S3] |

How to check eligibility before applying: Twilio Lookup line type [S3], or the Hosted Numbers Eligibility API. The Eligibility API is "Public Beta" and "not covered by a Twilio SLA"; Twilio's 2024 changelog says it returns results in minutes. [S22][S26] The current provider's name and number type are also what the separate "find the provider" task should capture.

### LOA and verification steps (Console flow per FAQ) [S3][S5][S20]

1. **Create the hosted number order.** Twilio runs a preliminary check (format, country, type) and an SMS-eligibility check (not already messaging-enabled). Status moves to `received`.
2. **Verify ownership.** Twilio phones the number and the person answering enters a security token.
   - The code is valid 10 minutes.
   - Up to 3 attempts are allowed before the order goes to `action-required`.
   - Numbers behind a phone menu (IVR) can be reached by adding wait characters (`w`) to the extension.
   - The porting page describes this as a one-time passcode. [S21]
3. **Sign the electronic Letter of Authorization (LoA).**
   - It is sent via HelloSign to a chosen email address.
   - "The information and signature on your LoA must match the authorized user's name and service address provided by their current voice provider."
   - The service address must be a physical address, not a PO box.
   - The signer is "an individual who is a decision maker for the phone number".
   - Twilio also needs an Address object: friendly name = business, first/last name = the authorized person.
4. **Carrier processing.** "Landline numbers will take up to one business day, while Toll-Free numbers can take up to 2-3 business days."
5. **Testing** (short), then `completed` / `in-use`.

Failure timeouts: an LoA not signed within 7 days, or an order idle in verification for 7 days, goes to `action-required`. After more than 7 days in `action-required` the order is marked `failed`. Support is at HostedSMS@twilio.com. [S3][S5]

Signed LoAs appear in Console under Phone numbers & senders > Port and host > Authorization documents. Hosted numbers are under the same page's "Host numbers" tab. [S6][S7]

### Availability caveat (read before planning)

- The FAQ banner says: "The Hosted Phone Numbers API is in development and not intended for use by new customers ... New customers should wait for the Hosted Phone Numbers GA release." (updated 2026-09-25) [S3]
- The quickstart says "Developer Preview" and that early access is by request (updated 2026-07-31). [S5]
- A toll-free help article calls Hosted SMS "Developer Preview" (updated 2026-01-05). [S23]
- Against that, two Console how-to articles created 2026-09-11 and updated 2026-12-11 describe a live "Host numbers" tab. [S6][S7]
- The banner may cover only the API and not the Console, but no source says so. **Ask hostedsms@twilio.com whether a new direct account can host a US local number today, and through which path.**

### How long hosting takes

- Owner actions (answer the verification call, sign the LoA) can be done the same day.
- After that: up to 1 business day for a landline, or up to 3 for toll-free. [S3]
- Add time for the current provider to remove existing SMS enablement, if any. This is unknown and depends on the provider.
- After hosting completes, adding the number to the registered campaign triggers "Number Registration", which "often completes within minutes" but can take up to 24 hours. [S16]

---

## 2. A2P 10DLC brand and campaign

### Brand types

| | Sole Proprietor | Low-Volume Standard (LVS) | Standard |
|---|---|---|---|
| Who | Individuals or small businesses in the US/Canada **without** an EIN. "Customers with EIN number are NOT ELIGIBLE." [S9][S27] | Has an EIN; under 6,000 segments/day [S8][S28] | Has an EIN; over 6,000/day, or wants a Trust Score [S8][S29] |
| Brand fee | $4.50 one-time [S8] | $4.50 one-time [S8] | $46 one-time (includes $41.50 secondary vetting) [S8][S29] |
| Secondary vetting / Trust Score | No [S9] | No ("A Low Volume Standard Brand is an A2P Brand registration that skipped Secondary Vetting") [S29] | Yes, automatic [S29] |
| Campaigns / numbers | 1 campaign, 1 number, 1 MPS [S9][S27] | Up to 5 campaigns; more than 1 number per campaign [S28][S10] | Up to 5 campaigns; more than 1 number per campaign [S10] |
| Daily limit (T-Mobile) | 1,000/day (about 3,000 across US carriers) [S27] | 2,000/day (about 6,000 across US) [S27] | 2,000 to unlimited by Trust Score [S4][S10] |

A few hundred messages a month is far under every limit, so Standard's extra $41.50 buys nothing here.

**Sole Proprietor details needed** [S9][S28][S30]:
- Brand or business name: the real business name, which is usually the owner's name, or a DBA.
- Owner's first and last name.
- A non-disposable email. Each email can be used for at most 10 brands across all of TCR.
- Contact phone (any type).
- A **mobile** number for the SMS OTP. Rules for this number:
  - It must be a real US/Canada mobile number.
  - It cannot be a Twilio or other CPaaS number, and VoIP numbers fail.
  - It can be used for at most 3 brands.
  - The OTP must be answered within 24 hours.
- A US or Canada address (a PO box is allowed). Each address can be used for at most 10 brands.

Also: "Using SSN to register your brand. If you used your SSN to file your taxes, you should register as a sole proprietor." [S31]

**LVS / Standard details needed** [S28][S32][S31]:
- Legal business name, **exactly as on the IRS CP 575 EIN letter** (or a 147C letter if the CP 575 is lost). Not the name from a W-2 or W-9.
- EIN (DUNS is not accepted for US brands).
- Business type: the current docs list Co-operative, Corporation, LLC, Non-profit Corporation, Partnership. A 2025 help article also lists Sole Proprietorship (see discrepancy note below).
- Company status (private/public), industry, website URL, social media profile URLs.
- Regions of operation.
- Physical address matching the registered business address. A branch address "might produce a mismatch".
- Authorized representative: name, email, title, phone, and job position (Director/GM/VP/CEO/CFO/General Counsel/Other).
- Business identity: "direct customer". The school is a direct brand, not an ISV.

Notes on these details:
- Newly issued EINs take "around 30-90 days" to propagate to the validation databases. An urgent appeal with the CP 575/147C "usually takes 5-7 business days". [S31]
- The Authentication+ email 2FA step ($12.50 per retry) applies only to **public** for-profit brands (and to government brands from 2027-01-21). It does not apply to a private school. [S33][S8]

**Before the brand: Primary Customer Profile in Trust Hub.** Twilio says it "may take 72 hours or more" to approve, "While it's pending approval, you can continue to the next step." [S15][S9] Only account Owner or Admin users can submit registrations. [S34]

### Campaign use case that fits

Use cases relevant to a school replying to people who asked to be contacted [S11][S12]:

- **Customer Care**: "Support, account management, and other avenues of customer interaction". Standard use case, **$10/month**.
- **Low Volume Mixed**: "Used to send messages of multiple use cases such as customer care and delivery notifications". It sits at the lowest throughput tier regardless of Trust Score. LVS-eligible, **$1.50/month**, up to 2,000 segments/day to T-Mobile. [S8][S11]
- **Sole Proprietor**: the only option for a Sole Prop brand, **$2/month**. [S8][S11]
- **Avoid Marketing.** CTIA: adding a promotional call-to-action such as a coupon code "may place the message in the promotional category", and promotional texts need the consumer to "agree in writing". [S13] Slice 1 has no bulk or automatic texts, so a non-marketing use case fits. Keep offers and discounts out of replies.

Recommendation: an LVS brand with a **Low Volume Mixed** campaign. It costs less than Customer Care and covers both customer-care replies and the follow-up details a trial or private lesson needs (time, location, what to bring). If the school has no EIN, use a Sole Proprietor brand and campaign.

### What vetters expect: description, opt-in (message flow), samples, keywords [S12][S18][S32]

**Campaign description** (40-4096 characters) must say "Who is sending the message? Who is receiving it? Why are they receiving it?" It must match the brand, the use case and the samples. Do not put PII in it.

Shape of a description (draft, not tested with a vetter): "Messages are sent by [School legal or DBA name] to prospective and current students, or their parents, who asked the school to contact them about a trial class or private lesson by web form, phone call, in person, or by texting the school first. Messages are one-to-one staff replies about scheduling and class details."

**Message flow / opt-in** (40-2048 characters). Twilio says this is "the heart of your registration, and it's also where most rejections happen". List **every** opt-in method, with a public URL or a hosted screenshot as proof of each. [S12] Requirements for the methods this school would use:

- **Web form.** Must have all of the following:
  - A phone field.
  - An SMS consent checkbox that is **not pre-selected**.
  - A description of the message type and the message frequency.
  - "Msg & data rates may apply".
  - HELP and STOP instructions.
  - Links to Terms and Privacy Policy.
  - A clear submit button.

  The privacy/terms acceptance checkbox must be separate from the SMS consent checkbox. Marketing and transactional consent need separate checkboxes. If the form is not live yet or sits behind a login, provide a public screenshot link, including the after-submit state. [S12] Twilio's sample website opt-in wording: "By providing your phone number, you agree to receive text messages from ACME. Message and data rates may apply. Message frequency varies." [S35]
- **Verbal (phone call or walk-in).** Allowed for non-marketing, but "Verbal consent is not enough for marketing use cases". The script must cover:
  - The service.
  - Message frequency.
  - Msg & data rates.
  - HELP and STOP.
  - Links to Terms and Privacy Policy.
  - An explicit yes/no.
  - Confirmation of enrollment (a confirmation text).

  Include the full script in the message flow. [S12]
- **Paper form (walk-ins).** Must include:
  - Mobile number field.
  - Description of the texting service.
  - Message frequency.
  - Msg & data rates.
  - HELP and STOP.
  - Terms and Privacy links or a QR code to them.
  - A consent checkbox or signature.
  - Date.
  - Signature.

  "You must keep physical copies of completed forms." [S12]
- **Consumer texts first.** CTIA calls this conversational: "If the Consumer initiates the conversation and the Non-Consumer simply responds, then no additional permission is expected." [S13] Listing it as an opt-in path in the message flow costs nothing and matches reality.

**Opt-in confirmation message** is "Required for all recurring campaigns, regardless of opt-in method". It should include brand name, "Message and data rates may apply", help contact, opt-out instructions, and frequency. Twilio's example: "Welcome to Acme Alerts! You'll receive up to 4 msgs/month. Msg & data rates may apply. Reply HELP for help, STOP to cancel." [S12]

**Sample messages**: 2-5 of them, each 20-1024 characters. Templated fields go in brackets. At least one sample names the business and at least one includes "Reply STOP to opt out". Cold-outreach-looking samples cause rejection. [S12][S32][S35] Draft shapes (illustrative, not tested):

- "[School name]: Hi [First name], thanks for asking about a trial class. We have openings [Day] at [Time]. Reply with a time that works. Reply STOP to opt out."
- "[School name]: Your private lesson with [Instructor] is set for [Date] at [Time], [Address]. Wear comfortable clothes. Questions? Reply here or call [Phone]."
- "[School name]: Following up on your call today about classes for [Name]. Want us to hold a spot in [Class] on [Date]? Msg & data rates may apply. Reply HELP for help, STOP to opt out."

If samples include a phone number or a link, tick "embedded phone" or "embedded links". Links must be HTTPS on the brand's own domain, with no public URL shorteners. [S12][S19]

**Keywords**:
- Opt-out: STOP, UNSUBSCRIBE, END, QUIT, HALT.
- Help: HELP, INFO.
- Opt-in (only if keyword opt-in is offered): START, UNSTOP.

The opt-out reply must name the brand and confirm no further messages. The help reply must include brand name plus phone, email or website. Twilio's default opt-out handling can do this. Custom keywords and messages are only required when you manage them yourself. [S12][S18]

**Vetting**: every campaign (Sole Prop, LVS, Standard) goes through manual vetting with a $15 fee. Twilio says this is "an industry-wide requirement ... Every messaging provider who services A2P Campaigns is required to conduct this vetting." [S17] Brand **secondary vetting** is separate: Standard brands only, automatic, $41.50. [S29]

---

## 3. Cost

### One-time and monthly fees (Twilio pass-through of TCR/carrier fees) [S8][S17][S14]

| Item | Sole Prop | LVS | Standard |
|---|---|---|---|
| Brand registration (one-time) | $4.50 | $4.50 | $4.50 |
| Secondary vetting (one-time) | - | - | $41.50 |
| Campaign vetting (one-time, "non-refundable") | $15 | $15 | $15 |
| Campaign monthly | $2 | $1.50 Low Volume Mixed, or $10 Customer Care | $10 standard use case |
| Number monthly (hosted, see note) | $0.50 | $0.50 | $0.50 |
| Vetting appeal (if needed) | $11 | $11 | $11 |

- Fee timing: the brand fee is charged "at the time of creation with TCR", even if the brand ends up unverified. The campaign fee is "billed at time of approval, then as a renewal fee for the same amount each month" until the campaign is deleted. [S8]
- These amounts reflect TCR's 2025-08-01 increase (brand $4 to $4.50, vetting $40 to $41.50, appeal $10 to $11). [S8] Several older help pages still show $4 and $44, which is stale; see the discrepancies list.
- Number monthly: Twilio's US pricing page lists long codes at $1.15/month "Twilio leased" and $0.5/month "Bring your own number". The page does not define "bring your own number". I am inferring that a hosted number is billed at that rate; confirm with Twilio. [S14]
- If campaign submission needs a Twilio-leased number as a placeholder (see section 4), add $1.15/month while that number exists. [S14]

**First-month total, LVS + Low Volume Mixed:** $4.50 + $15 + $1.50 + $0.50 = **$21.50**, then **$2/month** plus messages. With Customer Care instead: $30 first month, then $10.50/month.

### Per-message rates (pricing page "current as of November 2026") [S14]

- Twilio fee: **$0.0083 per SMS segment**, inbound and outbound. MMS costs $0.022 outbound and $0.0165 inbound.
- One segment is 160 GSM characters. Twilio's pricing says "per 160-character segment". Longer texts bill as multiple segments.
- Volume discounts start above standard tiers; Twilio does not publish the tiers. [S14]

Carrier fees for long code (10DLC), per segment, passed through "with no added cost" [S8][S14]:

| Carrier | SMS out | SMS in | MMS out | MMS in |
|---|---|---|---|---|
| AT&T | $0.0035 | $0.0035 | $0.009 | $0.009 |
| T-Mobile | $0.0045 | $0.0025 | $0.01 | $0.01 |
| Verizon | $0.005 | - | $0.007 | - |
| US Cellular | $0.005 | $0.0025 | $0.01 | $0.01 |
| All other carriers | $0.0042 | - | $0.01 | - |

T-Mobile and US Cellular raised fees on 2026-01-19. T-Mobile 10DLC outbound went from $0.0030 to $0.0045, and inbound to $0.0025. [S36] Separately, Twilio charges $0.001 for each message that ends in "Failed" status. [S14]

The pricing page does not show a separate unregistered-traffic surcharge. Twilio's 10DLC overview says unregistered senders "will receive additional carrier fees". [S2] Error 30034 says Twilio blocks unregistered 10DLC sends anyway. [S1] So registration is a precondition, not a choice between paying a surcharge and registering.

### Worked estimate (my arithmetic, not a Twilio quote)

Assumptions: single-segment SMS, traffic split evenly across AT&T, T-Mobile and Verizon, no MMS.

| Volume per month | Twilio fee | Carrier fees out | Carrier fees in | Messaging total |
|---|---|---|---|---|
| 300 out + 300 in | 600 x $0.0083 = $4.98 | 100 x ($0.0035 + $0.0045 + $0.005) = $1.30 | 100 x ($0.0035 + $0.0025 + $0) = $0.60 | **about $6.90** |
| 500 out + 500 in | $8.30 | about $2.17 | about $1.00 | **about $11.50** |

All in, at 300 messages each way with LVS + Low Volume Mixed and a hosted number: about **$9/month** after the one-time **$19.50**.

---

## 4. Timeline, rejection reasons, and what can start now

### Typical approval times

| Step | Twilio's stated time | Source |
|---|---|---|
| Primary/Individual Customer Profile | "72 hours or more"; the next step can start while it is pending | [S15][S9] |
| Brand (LVS/Standard) | TCR review "typically occurs within a few minutes"; "in some cases, may take up to 24 hours"; `IN_REVIEW` manual review "seven business days or more"; secondary vetting manual review "up to 7 days" | [S15][S2] |
| Brand (Sole Prop) | "Approval typically occurs within a few minutes"; the OTP must be answered within 24 hours | [S9] |
| Campaign vetting (Standard/LVS) | "up to 5 business days for standard use cases"; contact Support after 10 days | [S15][S17] |
| Campaign vetting (Sole Prop) | "between 5-10 days" | [S9] |
| Hosted SMS (landline) | Up to 1 business day after the LoA is signed | [S3] |
| Hosted SMS (toll-free) | Up to 3 business days, then Toll-Free Verification of about 3-5 business days | [S3][S25] |
| Number Registration (after adding the number to the campaign's Messaging Service) | "often completes within minutes"; plan for "up to 24 hours" | [S16] |
| EIN identity appeal, if brand verification fails | "usually takes 5-7 business days" | [S31] |
| Newly issued EIN propagation | "around 30-90 days" | [S31] |

The clean path is about 1-2 weeks: profile and brand in the first few days, then campaign vetting of up to a week. Each campaign rejection adds another vetting cycle and another non-refundable $15. [S17]

### Common rejection reasons

Brand [S31][S28][S37]:
- Legal name does not exactly match the CP 575/147C letter. A DBA, trade name or abbreviation in the legal name field is wrong.
- DUNS number used instead of an EIN, or an SSN used.
- Address differs from the registered address.
- A recently issued EIN that has not propagated yet.
- Sole Prop specific: the business actually has an EIN; the OTP number is VoIP/CPaaS or was used more than 3 times; the email or address was used more than 10 times; the brand name is not a real name.

Campaign [S19][S12][S35]:
- **Website:**
  - The site does not load, is parked, or does not represent the registered business.
  - It is only a form or landing page with no business context.
  - It requires a login.
  - It does not explain the messaging use case.
- **Privacy policy:** missing, or does not say that mobile opt-in data and consent will not be shared or sold for marketing.
- **Consent:**
  - Consent is bundled with general terms.
  - The checkbox is pre-checked.
  - Messaging is required to get the service.
  - Disclosures (type, frequency, Msg & data rates, STOP) are missing.
- **Message flow:** vague (e.g. "Customers sign up"), a method not listed, or no evidence for paper or verbal opt-in.
- **Fields don't match each other:** the description is vague or does not match the use case or samples; samples lack the brand name or opt-out; the brand name, website and email domain point to different businesses; a free email domain (gmail, yahoo) is used for a corporate brand.
- **Links and data:** PII in registration fields; HTTP links or public URL shorteners in messages; excessive brands on one EIN.

Some rejection types can be fixed and resubmitted. Prohibited content cannot. [S19]

### What can start before the phone provider is known

These steps do not depend on the provider:

1. Collect the business details in the checklist below, starting with whether an EIN exists and the CP 575/147C letter.
2. Build and publish the website pieces vetters check:
   - Business pages showing name, contact details and services.
   - A privacy policy page.
   - An SMS terms page.
   - A web form with SMS consent that meets the section 2 list.
   - A verbal consent script.
   - A paper walk-in form.
   - Confirmation, help and opt-out message texts.

   This is the slice 1 web work, and it is what most rejections are about. [S12][S19]
3. Create the Twilio account, the Primary Customer Profile (72+ hours) and the brand. The brand's address, phone and email fields do not need to be the hosted number. [S15][S28]
4. Email hostedsms@twilio.com to confirm Hosted SMS is available to a new account. [S3]

These steps depend on the provider or the number:

- **Hosting itself.** It needs the authorized user's name and service address as the current voice provider has them, the LoA signer, removal of any existing SMS enablement, and the number type. Hosting is impossible if the number is mobile. [S3]
- **The campaign's number.** Twilio's guides say "Campaigns require an associated Messaging Service with at least one Twilio 10DLC Phone Number in its Sender Pool", and a hosted number must be "fully provisioned ... before adding them to your Campaign/Messaging Service". [S15][S16] Two options:
  - Submit the campaign with a $1.15/month Twilio-leased placeholder number, then add the hosted number when hosting completes. This only suits LVS, which allows more than one number. A Sole Prop campaign allows exactly one, so a swap later means deregistration and re-registration, which Twilio advises against. [S16][S9]
  - Wait for hosting to finish, then submit the campaign.

  Twilio does not say outright whether the Console blocks a campaign submission whose Messaging Service has no numbers. Check in the Console or with Support.
- **Toll-free.** If the number turns out to be toll-free, the 10DLC brand/campaign is not used for it. Toll-Free Verification applies instead. [S24][S25]

---

## 5. What the privacy policy and terms must say

Twilio's campaign onboarding guide (updated 2026-12-03) says "Every registration needs to include both a privacy policy and terms and conditions ... Both are required for approval." [S12]

**Privacy policy must** [S12][S35][S32][S13]:
- "Disclose what data you collect and how it's used."
- State that mobile information and opt-in consent won't be shared with third parties or affiliates for marketing or promotional purposes. Twilio suggests this sentence: "We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes."
  - Sharing with subcontractors for support services such as customer service is permitted.
  - Language suggesting SMS consent can be "shared, rented, transferred, or sold" causes rejection. [S19]
- Be on "a page titled 'Privacy policy'" and "Mention the registered brand name".
- Twilio's collect-business-info page also asks privacy policies to "disclose message frequency, and include 'message and data rates may apply'". [S32]
- CTIA asks that it be "conspicuously display[ed]", "easily accessed by the Consumer (e.g., through clearly labeled links)", and "referenced in and accessible from the initial call-to-action". [S13]

**Terms and conditions must** [S12][S32]:
- Name the program or brand.
- Describe the program.
- Include "Message and data rates may apply".
- State the message frequency or recurring-message disclosure.
- Give customer support contact information.
- Give complete opt-out instructions (HELP and STOP), "displayed in bold".
- Link to the privacy policy.
- Include "Carriers are not liable for any delayed or undelivered messages".
- Be publicly accessible and hosted on the business's own domain.

The privacy and terms links in the registration must match the links shown in the opt-in (web form, paper form, script). [S12] Twilio suggests messaging-specific policy pages so they are easier to keep current, and recommends legal review. [S12]

---

## Checklist: business details the owner must gather

Business identity
- [ ] Whether the business has a federal EIN (decides Sole Proprietor vs LVS)
- [ ] IRS CP 575 EIN confirmation letter, or a 147C letter if lost (exact legal name and EIN)
- [ ] Legal business name exactly as on that letter, and any DBA or customer-facing name
- [ ] Business type (LLC, corporation, partnership, sole proprietorship, etc.)
- [ ] Company status (private)
- [ ] Industry category
- [ ] Registered business street address (no branch address, matching tax records)
- [ ] Business website URL (live, publicly reachable, represents the school)
- [ ] Social media profile URLs
- [ ] Regions of operation

People
- [ ] Authorized representative: full name, business email (on the business domain, not free mail), job title, job position, phone
- [ ] Optional second point of contact
- [ ] Twilio account Owner or Admin who will submit the registration
- [ ] Sole Prop only: owner's first and last name, a personal US mobile number (not VoIP, not used for more than 3 brands) for the OTP, and an email and address not used for more than 10 brands

The phone number (from the provider task)
- [ ] The number itself and its type (landline, VoIP, mobile, toll-free)
- [ ] Current voice provider name
- [ ] Whether the number is currently text-enabled at that provider, and how to have SMS removed
- [ ] Authorized user name and service address exactly as the provider has them on the account
- [ ] Physical service address (no PO box)
- [ ] Who will answer the verification call, and any phone menu path to reach a person
- [ ] Email address of the person who will e-sign the LoA
- [ ] For toll-free: the RespOrg, if known

Messaging program (for the campaign)
- [ ] Every way people ask to be contacted (web form, phone call, walk-in, texting first)
- [ ] Public URL or screenshot of each opt-in (web form before and after submit, paper form image, verbal script)
- [ ] Privacy policy URL and SMS terms URL on the school's domain
- [ ] Expected message frequency and monthly volume
- [ ] 2-5 sample messages
- [ ] Opt-in confirmation, HELP and STOP reply texts
- [ ] Support contact (phone, email or website) to put in the HELP reply
- [ ] Whether messages will include links or phone numbers

Billing
- [ ] Payment method on the Twilio account for registration fees and usage

---

## Discrepancies and staleness noted

- **Fees:** two help pages show pre-2025-08-01 amounts:
  - the brand comparison article (edited 2025-03-03): $4 brand, $44 Standard [S10];
  - the Sole Prop FAQ (updated 2026-05-22): $4 [S27].

  The fees article (updated 2026-09-26) and the vetting FAQ (updated 2026-10-27) show the current $4.50 / $46 / $15. This document uses the newer figures. [S8][S17]
- **Business type list:** the required-information help article (edited 2025-06-16) includes "Sole Proprietorship". The developer docs (updated 2026-10-30) list Co-operative, Corporation, LLC, Non-profit Corporation and Partnership only. If the school is a sole proprietorship with an EIN, check which option the Console offers. [S28][S32]
- **Hosted SMS maturity:** see the availability caveat in section 1. [S3][S5][S6][S23]
- **"Bring your own number" pricing:** the column on the pricing page is not defined there. [S14]
- **Campaign timing:** Standard/LVS vetting is stated as "up to 5 business days"; the Sole Prop guide says "5-10 days". [S15][S9]
- **CTIA:** Twilio cites the May 2023 Messaging Principles and Best Practices. A CTIA-domain search found no newer edition of that document; the separate Security Best Practices has an October 2025 edition. [S13]
- **TCR's own site:** shows a 2025 footer and a latest post dated 2025-08-07. It was used only to describe TCR's role ("the backbone support for the 10DLC messaging ecosystem"; brands register through a campaign service provider such as Twilio, not directly). [S38]

## Sources

All read 2026-12-11. Twilio help articles were read through the help center's article API, because help.twilio.com renders client-side. The "updated" column is the article's own `updated_at` or the docs page's `dateModified`.

| Id | Title | URL | Updated |
|---|---|---|---|
| S1 | Error 30034 | https://www.twilio.com/docs/api/errors/30034 | 2026-04-21 |
| S2 | Overview of US A2P 10DLC Messaging System and Carrier Benefits | https://help.twilio.com/articles/1260800720410 | 2026-11-02 |
| S3 | Hosted Numbers FAQ | https://www.twilio.com/docs/phone-numbers/hosted-numbers | 2026-09-25 |
| S4 | Programmable Messaging and A2P 10DLC (overview) | https://www.twilio.com/docs/messaging/compliance/a2p-10dlc | 2026-10-30 |
| S5 | Hosted Number Orders - API Quickstart | https://www.twilio.com/docs/phone-numbers/hosted-numbers/quickstart | 2026-07-31 |
| S6 | How do I manage hosted phone numbers? | https://help.twilio.com/articles/55716394062363 | 2026-12-11 |
| S7 | Where do I find my authorization documents for hosted numbers? | https://help.twilio.com/articles/55716349505435 | 2026-12-11 |
| S8 | Pricing and Fees for A2P 10DLC Service | https://help.twilio.com/articles/1260803965530 | 2026-09-26 |
| S9 | Direct Sole Proprietor Registration Overview | https://help.twilio.com/articles/52779180539803 | 2026-08-03 |
| S10 | Comparison between Sole Proprietor, Low Volume Standard, and Standard registration | https://help.twilio.com/articles/4407882914971 | 2025-09-12 (fees stale) |
| S11 | List of campaign use case types for A2P 10DLC registration | https://help.twilio.com/articles/1260801844470 | 2025-04-24 |
| S12 | A2P 10DLC Campaign Onboarding Guide | https://help.twilio.com/articles/11847054539547 | 2026-12-03 |
| S13 | CTIA Messaging Principles and Best Practices (May 2023), Exhibit II and sections 5.1-5.2 | https://api.ctia.org/wp-content/uploads/2023/05/230523-CTIA-Messaging-Principles-and-Best-Practices-FINAL.pdf | May 2023 |
| S14 | Twilio US SMS pricing ("Pricing current as of November 2026") | https://www.twilio.com/en-us/sms/pricing/us | Nov 2026 |
| S15 | Twilio Console Direct Standard and Low-Volume Standard Registration Guide | https://help.twilio.com/articles/52182476727195 | 2026-10-27 |
| S16 | A2P 10DLC Number Registration Best Practices | https://help.twilio.com/articles/19622397178139 | 2026-09-15 |
| S17 | A2P 10DLC Campaign Vetting FAQ | https://help.twilio.com/articles/11587910480155 | 2026-10-27 |
| S18 | A2P 10DLC Campaign Registration Recommendations | https://help.twilio.com/articles/26149060902555 | 2026-10-27 |
| S19 | A2P 10DLC Campaign Registration Rejected | https://help.twilio.com/articles/15778026827291 | 2026-09-10 |
| S20 | Hosted Number Order Resource | https://www.twilio.com/docs/phone-numbers/hosted-numbers/hosted-numbers-api/hosted-number-order-resource | 2026-07-14 |
| S21 | Porting and Hosting Numbers | https://www.twilio.com/docs/numbers-and-senders/port-host | 2026-09-25 |
| S22 | Eligibility Resource (Public Beta) | https://www.twilio.com/docs/phone-numbers/hosted-numbers/hosted-numbers-api/eligibility-resource | 2026-09-28 |
| S23 | Can I Add the SMS Capability to my Toll-Free Phone Number Without Porting it Into Twilio? | https://help.twilio.com/articles/223181168 | 2026-01-05 |
| S24 | Toll-Free Verification for Hosted and Ported Numbers | https://help.twilio.com/articles/19613116154907 | 2026-05-22 |
| S25 | Toll-Free Message Verification for US/Canada | https://help.twilio.com/articles/5377174717595 | 2026-06-01 |
| S26 | Changelog: Hosted Numbers Eligibility API Now in Public Beta | https://www.twilio.com/en-us/changelog/hosted-numbers-eligibility-api-now-in-public-beta-for-us-and-can | 2024-05-03 |
| S27 | A2P 10DLC Sole Proprietor Brand Registration (FAQ) | https://help.twilio.com/articles/9550596959643 | 2026-05-22 (fees stale) |
| S28 | Required information for United States A2P 10DLC registration | https://help.twilio.com/articles/13718729624091 | 2025-09-12 |
| S29 | Understanding A2P 10DLC Standard Brand Secondary Vetting Pricing | https://help.twilio.com/articles/4403988619163 | 2026-09-30 |
| S30 | Common Reasons for Sole Proprietor Brand Registration Failure | https://help.twilio.com/articles/14488596590491 | 2026-10-08 |
| S31 | A2P 10DLC Brand Approval Best Practices | https://help.twilio.com/articles/4405758341659 | 2026-11-10 |
| S32 | Gather the Required Business Information | https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/collect-business-info | 2026-10-30 |
| S33 | Authentication+ for A2P 10DLC Brand Registrations | https://help.twilio.com/articles/29499398652059 | 2026-12-01 |
| S34 | A2P 10DLC Messaging Registration Process | https://help.twilio.com/articles/1260801864489 | 2026-05-22 |
| S35 | How to collect customer consent in A2P 10DLC campaigns | https://help.twilio.com/articles/26147853183259 | 2024-09-16 (older; consistent with S12) |
| S36 | T-Mobile Messaging Carrier Fee Changes (January 2026) | https://help.twilio.com/articles/44609260499995 | 2025-12-19 |
| S37 | New Requirements for A2P 10DLC Registrations | https://help.twilio.com/articles/9384240223259 | 2026-06-16 (mostly 2022-2023 history) |
| S38 | The Campaign Registry home page | https://www.campaignregistry.com/ | undated; footer 2025 |
