# AI Forex Journal

To use the journal from your phone, follow the [Render deployment guide](docs/render-deployment.md).

A local journal app that compares a completed forex session with your strategy rules. Python retrieves market data, calculates indicators, and evaluates the built-in four-factor strategy. OpenAI writes commentary around those results. Written strategies can also use the original AI review mode.

The frontend uses React and Vite. The backend uses FastAPI and a local SQLite database.

## Current features

- **Trades:** record a manual EUR/USD entry, optionally retain a saved setup's evidence, add one full exit, and keep your discipline self-review separate from the Python-calculated pip and R result.
- **Evaluate setup:** capture a proposed long/short EUR/USD H4 setup with manual support/resistance zones, freeze the available market evidence and current four-factor results, and request a separate grounded AI assessment. Saved setups reopen without fetching newer prices or regenerating AI.
- **Today:** follow the active New York session with automatic completed-candle updates, provisional strategy averages, pending candle slots, and a manually generated AI summary. The **Four-factor score** card shows the average for completed H4 candles and the latest completed candle’s ID, net score and direction. Select **Evidence** to jump to the per-candle breakdown below the chart. Save a frozen intraday review into Saved journals.
- **Generate journal:** choose a session date, select the scored four-factor strategy or a written strategy, add optional observations, then generate and edit a journal.
- **Strategy scores:** inspect each candle's factor outcomes, bullish/bearish points and alignment, with the current four-factor preset averaging all six completed candles and showing the final candle’s bias separately. Saved calculations remain separate from editable journal text.
- **Saved journals:** browse the calendar, fill missing dates for a month or enable daily auto-save. Open a saved session to request an optional AI summary, edit the journal or delete it after confirmation. Green/red days show the saved EUR/USD session's positive/negative price change.
- **Custom range journal:** choose inclusive start and end dates for up to 31 calendar days, review all completed H4 candles with the same four-factor rules as daily journals, and generate a short summary of the whole period.
- **Saved custom journals:** browse a separate date-range library, reopen the original calculations, edit or restore the summary, and delete after confirmation.
- **Strategy profiles:** save named rule sets, update them, copy their rules into the generation form, or delete a profile after confirmation.
- **Market evidence:** inspect all six candles, including open/close times, open and close prices, candle change percentage, and indicators. Momentum displays five decimal places.

## Economic calendar for Today, trades and setups

On **Today**, the **Economic events** card shows the next seven days in New York time with links to official sources. It sits beside the session summary on wide screens and below it on narrow screens. Expand **Past 7 days** for recent scheduled events. Orange-red dots mark events on matching H4 candles, including the forming candle. Later events stay in the list until their candle exists. The calendar refreshes with **Refresh data** and every minute while Today is visible. Calendar errors leave the market data and scoring available.

**Upcoming events** appears beside the AI Coach for open trades. It lists the next seven days from the current time in New York, including FOMC policy announcements, press conferences and minutes, ECB policy decisions and press conferences, and the U.S. BLS Consumer Price Index (CPI) release. Expand **Past 7 days** to see events whose scheduled time has passed. Event links open the official source. The card reports missing or stale schedule coverage. Trade charts mark calendar events in the recent seven days and upcoming events that already have a matching H4 candle. Select a marked candle for exact times and source links.

The backend reads the Fed’s monthly HTML calendar, the ECB Governing Council calendar, and the official BLS CPI release schedule. CPI times use New York time. If BLS cannot be reached, the app uses its last successful observation or a dated published schedule labeled stale. CPI entries supply timing only. ECB times use the published Frankfurt timetable and local daylight-saving rules. The central banks’ RSS feeds identify published decisions. A numeric rate is shown only when the official release contains a recognized result. The card checks the backend every minute while the Trades page is visible with an open trade or entry form. Schedule downloads are cached for four hours and decision feeds for ten minutes. Opening a coach review also checks the cache. No calendar API key or background service is required.

Timestamped observations are retained in SQLite. A review freezes the calendar available at its cutoff and uses only observations captured by the recorded entry time for entry evidence. Coverage starts when the app first checks a source. An unavailable calendar still permits trade scoring and review.

## Overall AI assessment

New **Trades** and **Setup evaluator** reviews lead with Python’s weighted assessment of the recorded or proposed direction. The model explains the frozen result and cites the evidence. Its response schema excludes the overall score and verdict. The individual assessment, AI Second Eye and original four-factor scores remain separate. Older reviews keep their original results.

Choose **Expand** to switch between the three assessments. Each has its own overview and expandable groups in the right-hand menu. The first two groups open by default. A shortcut opens the group containing its destination.

Select **ⓘ** beside **AI Second Eye** to compare the assessments. The guide explains what each one answers, who determines the result and why the readings can disagree. Each card shows the selected review’s saved result or availability and links to its overview. Earlier reviews show only their available assessments.

- **Overall** shows the official verdict, explanation, any overrides and the advisory AI second opinion. Under **Score inputs**, open **Four factors**, **H4 structure**, **Zone reactions** or **Daily & weekly** to see the saved evidence alongside its contribution. When the review has no verified numerical score, the same group is called **Strategy & market data**. A measured zero is still a score. **Supporting context** separates the forming candle, volatility, events, releases and counterargument from scored inputs.
- **Setup assessment** or **Trade assessment** shows the strategy interpretation, four-factor scores, zone comparison, supporting and conflicting evidence, and conditions to watch. Setups include the saved range. Trades include the entry premise and changes since entry.
- **AI Second Eye** shows the unscored interpretation, cited facts and counterargument. **Market data** separates H4 structure, daily and weekly closes, volatility and official releases. The forming candle belongs only to Overall. Scheduled events appear in Overall and the strategy assessment as timing context.

Find saved history, zone comparisons and review notes under **Supporting context** in Overall, **Strategy data** in the Trade or Setup assessment, and **Strategy cross-check** in AI Second Eye. The latest eligible completed H4 close determines which zone reactions qualify. Open **Zone comparison** for earlier visits and the saved chart. Shared evidence opens within the active assessment. The saved strategy interpretation stays in the Trade or Setup tab.

Open **Trade details & notes** or **Setup details & notes** from any assessment to see the prices and notes saved with that review. Dates in the review use New York time, including daylight saving changes. Original notes and archived requests retain their original text. In Trades, **New review inputs** opens the draft for a future review. **Assessment inputs** shows the selected saved review.

Each completed assessment has three items under **About this review** — **Assessment tree**, **Where the AI looks** and **Assessment inputs**. **Assessment tree** explains how that result was reached using its saved readings and cited evidence. The AI selects a setup label from validated evidence. For current trade reviews, Python sets alignment from the latest eligible H4 close. AI Second Eye checks the premise against broader market evidence without assigning a score.

Choose **About this review → Assessment tree** in any tab of Trades AI Coach or Setup Evaluator. Expand the result to see the saved cutoff and a shortcut to **Review info**. Follow the Python and AI branches to inspect individual calculations, rules and cited evidence. Each branch links to the relevant detail when available. The tree reads the selected review without fetching live prices, generating a new assessment or applying newer rules to an earlier review.

**Assessment inputs** brings the evidence, input guide and original request together for each tab. **Where the AI looks** highlights the saved H4 windows behind each assessment. Select a row to see the candles and open **What the labels mean** for that tab’s legend. These pages use saved data and make no additional AI requests.

- **Overall** marks verified scoring inputs as **Scored**, including a measured zero. Overlapping averages are **Reference** readings. Zone history is **Context**, with a separate note when a verified reaction at the latest close counted. Only Overall can show a **Provisional** forming candle. See **Scoring breakdown** for the full weighting and override checks.
- **Trade assessment** marks the latest eligible H4 close that set alignment. Entry and the trade-to-date average are references. **Setup assessment** compares the saved four-factor windows and zone evidence without adding another numerical score.
- **AI Second Eye** uses strategy readings as references and market history as context. It has no separate score. The timeline shows where the readings came from. A highlighted window does not mean the AI cited every candle.

On **Where the AI looks** in Trades and Setup Evaluator, select a marked candle or use the **Marked candles** group in the chart menu. Switching assessment tabs and returning to the chart restores that tab’s selected window within the same review. In Setup Evaluator, **Saved range → View on chart** opens the saved **Custom range** in the current tab. The shortcut appears only when the start, end and candle count match the completed candles. The two lists below the chart use the selected assessment's saved cutoff and New York time.

- **AI citations** shows the evidence IDs the AI explicitly returned in that tab, including required references. Purple squares identify references tied to a single H4. **Cited here** on a window applies to the named reading as a whole. An average does not mark all of its candles. **No direct citation** leaves open whether the AI considered that input. See **Assessment inputs** for the full available evidence.
- **Economic events** uses orange dots for the saved schedule or official publication times that match a candle. The trade and setup assessments show schedules, AI Second Eye shows official results, and Overall can show both. Scheduled timing and published figures remain separate records even for the same event. **Calendar cited** and **Summary cited** refer to the group only. AI Second Eye can cite an individual release.
- The lists keep upcoming events, undated observations and events outside the saved H4 history off the price chart. A trade can show the same event at entry and review. The chart uses no later prices or live calendar data. These annotations do not change scores or verdicts.

In **Overall → About this review → Where the AI looks**, the chart opens with the weighted four-factor periods shaded together. Select a period to isolate it, use **Focus range** to zoom, or choose **All periods** to compare them. Each card shows the saved New York times, H4 count, actual weight, market net and signed points toward Overall. Positive points support the saved direction, so a negative market net can add points to a short.

| Review | Earlier candles | Latest completed H4 |
| --- | --- | --- |
| Trades | 25% for earlier closes after entry | 30% |
| Setup Evaluator | 10% before the saved custom start and 25% from that start until the latest candle opens | 20% |

The three or two periods together account for 55% of Overall. An empty period shares its weight across the remaining periods. A period with missing scores keeps its weight and shows **Unavailable**. The chart matches each period to saved candles by opening time, closing time and count. If the full set cannot be matched, the combined shading is withheld. Forming candles and later chart prices are always outside the weighted periods.

Use the **Chart window** selector or the grouped rows below the chart to explore the evidence saved with a review. Short windows open zoomed in. **Show all** restores the available chart history. Only the highlighted candles belong to the selected window. Outside candles give context.

| Window | What to look for |
| --- | --- |
| Market structure | Dots show confirmed swings within up to 60 H4 candles. Select a saved break to see the swing, its confirmation two closes later and the closing breach. Persistence timing shows the six-close freshness check. |
| Higher timeframes | Each shaded section covers a completed day or week. Dots mark the closing candles used to compare the last three periods. Saved boundaries account for weekends and shortened trading weeks. |
| Volatility | ATR14 inputs show the history used for Wilder smoothing, up to 300 H4 candles. The separate comparison highlights the prior 20 ATR readings and ends before the latest reading. |
| Consolidation | The blue box spans the high and low of the last six closes. The dot just before the box marks the ATR14 baseline used for the range limit. |
| Zone reactions | Select a saved rejection, breakout or held retest to see its approach and confirmation. A held retest links back to the original breakout. A zone’s history shows earlier events as context. |
| Conditional overrides | The saved tail of up to three eligible closes shows which rules matched. Critical zones use their own eligible span with separate break and reclaim markers. These checks can lower an eligible verdict without changing its points. |

Overall shows verified scoring inputs and override checks. AI Second Eye uses the market windows as context. The individual trade and setup assessments include the applicable zone evidence alongside strategy readings. The chart omits windows that lack matching saved prices and never backfills them with later data.

Select **Review info** in the popup header for the shared assessment record. On small screens, look for the document icon. It shows the selected review’s status, last completed H4 candle, evidence cutoff, assessment or request time, model and saved prompt and strategy versions. Select **Done** or press Escape to return to the same section.

The right-hand menu follows the selected tab. On phones, use **Overall**, **Setup** or **Trade**, and **AI Second Eye** with the **Section** dropdown. Shortcuts open the matching tab and section. Switching tabs remembers your place within the open review. Earlier reviews show the sections available in their saved data.

### Assessment inputs

Open **About this review → Assessment inputs** in Trades AI Coach or Setup Evaluator. All three assessment tabs share one saved request.

Python checks generated text across all three tabs for common trading instructions and unsupported claims of certainty. For example, the coach can describe how a close below support could weaken a premise. A response telling you to move your stop fails validation. These checks use language patterns and can miss paraphrases. Your original notes and exact excerpts stay intact.

- **Input guide** opens first for completed reviews. Collapse a group, expand **Four factors** to read the saved rules, or choose **View** for a related detail. **How to read the labels** explains the evidence categories.
- The individual tabs open with **Use here**. Hover, focus or tap a label for that input’s role in the selected assessment. When a verified weighted score exists, switch to **Overall impact** to compare the same inputs with the separate Overall decision. Critical zone overrides appear only in that comparison and the Overall guide.
- **Trade assessment** separates the latest completed H4 alignment from changes since entry, price action, entry reasoning and levels, and event timing. Price action has a separate reading. While waiting for the first close, the guide shows the entry baseline.
- **Setup assessment** groups strategy evidence, zone confirmation, setup notes and any proposed plan, and event timing. The AI compares overlapping score windows without adding them together or assuming a trade was filled.
- **AI Second Eye** groups the available market direction, market conditions, strategy and zone evidence, and challenges to the premise. It uses published results where available. Future schedules and forming candles stay outside this unscored second opinion.
- In a weighted **Overall** review, **Scoring inputs** explains the numerical contributions, including swing persistence within H4 structure. **Conditional overrides** separates the checks on recent H4 scores, changes of character and any relevant critical zones. These checks add no points. **Interpretive context** covers history, risks and published results. **Event timing** covers the saved schedule. A missing schedule means the review has no timing data.
- A verified weighted **Overall** guide shows each group’s maximum weight. The percentage describes the allocation. **Scoring breakdown** shows the actual points earned. The **Cited here** shortcut opens Evidence filtered to the current assessment’s explicit references.
- In all three tabs, **Overall impact** refers to that same saved Overall assessment. **Score** marks inputs Python uses for the −100 to +100 score. **Override check** marks inputs that can lower the verdict without changing the score. Recent four-factor H4 nets can do both. Check **Overall → Scoring breakdown** to see which rules actually triggered.
- Hover over, focus or tap an impact label to see how that specific input works. Score tips show the saved signed points and weight for each applicable component. Override tips show the long or short conditions and which matched at the cutoff. Only Supported and Strongly supported can be lowered, and only the strongest matching rule applies. AI-only tips explain what the AI can interpret from that input.
- **AI only** marks inputs used for interpretation, such as ordinary zone visits and event timing. Marked critical zones have a separate override check. **Partial score** and **Score unavailable** distinguish missing readings from a measured zero. The column appears only when the saved weighted calculation can be verified.
- **Evidence** follows the selected tab’s Input guide. Each section shows its item count and any citations for that assessment. Use **Collapse all** to scan the headings. **Additional evidence** keeps shared records outside the selected guide and items without a matching topic. Incomplete reviews keep their original groups by record type.
- Filter **Evidence** by **Calculations** to inspect saved strategy rules, setup score windows or trade alignment and price action. Expand score history for up to 30 individual H4 scores and up to five summaries of earlier closes. Select a close to inspect the available factor readings. Missing history is never filled from later chart candles.
- **Overall** also shows the saved scoring periods, base and applied weights, point contributions and override checks, including checks that found no match. These shared calculations are labeled **Overall only** in the other assessments. They have no citation IDs. A separately cited fact or matched rule keeps its own reference.
- **H4 swing direction** shows the confirmed highs and lows. **H4 structure details** groups persistence, swing breaks and consolidation under one shared citation. In weighted Overall reviews, the Evidence list and **Where the AI looks** show separate saved contributions for direction and persistence, including measured zeros. A matched change-of-character rule can affect an eligible verdict without adding points.
- **Setup details & notes** uses the zone history saved with the selected assessment. Two reviews of the same setup can have different visits and patterns before and within their custom ranges. Older reviews without a saved range breakdown retain the captured zone details.
- Under **Trade assessment → Assessment inputs**, **Entry premise & levels** includes the original stop and target even when both were explicitly recorded as missing. These are references for the plan. The entry H4 baseline remains under **Changes since entry**. Older records without level fields keep their available evidence.
- Search by section, topic, text, ID or date and filter by type or citation. Matching sections open automatically. **Cited here** shows explicit references in the selected assessment. Expand an item for details and citations across tabs. Some citations are required by the prompt. An uncited item may still have informed the interpretation.
- Expand **Trade notes & zone sources** for the saved rationale, observations and any zone correction notice. For setups, **Setup notes & saved range** shows the observations and the custom range selected for that review.
- **Scoring & exclusions** follows the same sections as the selected Input guide. Use **Collapse all** to scan the headings. In Overall, compare the saved baseline and official verdict, check which rules matched and see how missing inputs affected coverage. A measured zero and an unavailable score appear separately.
- The Trade assessment separates alignment from price action and changes since entry. The Setup assessment explains how overlapping scores and zone reactions inform the AI label. AI Second Eye explains how the AI checks the evidence without assigning points. Open **Scoring breakdown** for the weighted calculation or **Assessment tree** for the selected assessment.

New attempts save the exact application request in the journal database before calling OpenAI. **Instructions** shows the original prompt. **Full request** shows the formatted input or the original request arguments, including the input string, response schema and model settings. This record omits credentials and HTTP headers. It contains private notes and trade information, so treat the database and any copies as private. Deleting the associated trade or setup version also removes its request records.

The archive loads only when this page opens. Viewing it never runs a new assessment or fetches market data. Earlier reviews without an archive and incomplete reviews with a snapshot show **Saved evidence only**. If the archive cannot be loaded or verified, the saved snapshot stays available and **Retry** checks the archive again.

The 3, 6 and 12 H4 candle outcome reports are hidden in both reviews, on the trade card and below the setup chart. Recorded trade results and post-cutoff chart candles remain available. To restore the reports, set `SHOW_ASSESSMENT_OUTCOMES` in `frontend/src/assessmentOutcome.js` to `true` and rebuild the frontend.

### Reading the assessment tree

In **Setup Evaluator** or **Trades → AI Coach**, expand a completed review and choose **Overall → About this review → Assessment tree**. Follow the three numbered steps from the saved evidence to the Python calculations and AI interpretation. Expand a scoring group to inspect its signed contributions. The scale marks the weighted baseline before any conditional override. When a second opinion is available, it starts from that same baseline and cannot change Python’s verdict.

The page uses the selected assessment’s original direction, candle windows and saved explanation. Older or incomplete assessments show which steps were available. Opening it makes no market data or AI requests.

### Scoring breakdown

In **Trades AI Coach** or **Setup Evaluator**, open **Expand → Overall → Review → Scoring breakdown**. Compare the weighted baseline with the official Python verdict. Expand **AI second opinion** to see the advisory view and its citations. **Assessment weighting** and **Conditional overrides** expand independently. Older reviews show only the checks they saved. If a review has no eligible score, the page explains why and keeps any saved rule checks visible.

#### Assessment weighting v1

The weighting section shows the individual contributions, coverage and candle ranges. Positive points favor the proposed or recorded side. Negative points challenge it. The same market reading reverses sign for a short. The result measures alignment on a scale from −100 to +100. The weights are personal design choices without historical calibration or a probability interpretation.

| Component | Setup Evaluator | Trades AI Coach |
|---|---|---|
| Four factors · 55 | Latest H4 20, custom range excluding latest 25, preceding setup closes 10 | Latest in-trade close 30, all earlier in-trade closes 25 |
| H4 structure · 20 | Swing direction 15, persistence up to 5 | Same |
| Zone reactions · 15 | Strongest eligible match at the latest close | Same |
| Higher timeframes · 10 | Daily 7, weekly 3 | Same |

Python divides each period’s average market net by the saved maximum per candle, applies the side and multiplies by the allocated points. Each completed close enters one strategy period. The entry baseline, overlapping averages and streaks carry no second allocation. An empty period redistributes its allocation proportionally across the remaining strategy periods. A nonempty period missing a score stays unavailable. Coverage sums the weights of usable inputs, including neutral readings. Optional gaps never increase another category’s weight. A trade awaiting its first in-trade close shows **Awaiting H4 close**. Missing required readings give **Insufficient evidence** without a numeric result.

A persistent sequence earns 5 extra points in the swing direction, an established sequence 2.5 and an emerging sequence zero. The later of the two most recent swing confirmations must fall within the latest six completed H4 closes. A held retest contributes 15 points, a rejection 12 and a breakout 10. The strongest eligible match counts once. Equally strong opposing matches cancel. Proximity, older reactions, forming candles, volatility, news and trader notes have no direct points.

The total is the sum of the displayed contributions rounded to hundredths. At +25 the baseline is **Supported** and at +60 **Strongly supported**. At −25 it is **Contradicted** and at −60 **Strongly contradicted**. Inside the open interval from −25 to +25, opposing contributions or tied opposing zone reactions yield **Mixed evidence**. Otherwise the reading is **Neutral**. For example, +2/5 across all long strategy periods earns +22. The remaining 45 points can outweigh that. At +5/5 the maximum opposing evidence leaves +10 and a mixed verdict. Python then applies the conditional rules below.

In both Trades AI Coach and Setup Evaluator, **Overall → Overview** shows the verdict, its explanation and the saved scoring summary. Select **Cited evidence** to jump to **What shaped this verdict** on the same page. It groups the observations the AI cited into support, conflicts and additional context. AI Second Eye shows its own citations in its Overview.

Under **About this review → Assessment inputs**, **Input guide** lists the signals, context and timing inputs available to the overall assessment. The **Review info** button in the header shows the cutoff, model and strategy version. Earlier reviews keep their saved results.

#### Conditional overrides

The override section shows each saved rule check and the latest eligible H4 scores. The weighted score and baseline stay intact. Python sets the official verdict using the strongest applicable rule. The rules never stack, upgrade a verdict or change any four-factor points. Only **Strongly supported** and **Supported** can move lower.

| Completed H4 evidence | Effect on a favorable baseline |
|---|---|
| Opposing change of character at either of the latest two closes and the latest net opposes the direction | Lower one level |
| Both latest nets oppose the direction by at least 2 points each | Lower one level |
| All three latest nets oppose the direction and average at least 3 points against it | Cap at Mixed evidence |
| A critical support breaks on a long or critical resistance breaks on a short | Cap at Mixed evidence until a full reclaim |

One level takes **Strongly supported** to **Supported**, or **Supported** to **Mixed evidence**. Negative market nets oppose longs and positive nets oppose shorts. Missing scores and gaps interrupt the streak. Trades use closes strictly after entry. Setups use the entire captured scoring window through the cutoff, including candles before the custom range. The forming candle, later chart context and economic calendar cannot trigger these rules.

Mark **Critical zone** on a zone you want to test. A long needs a close strictly below the lower edge to break and strictly above the upper edge to reclaim. Reverse these edges for a short. Wicks, inside closes and edge touches never establish a break or a reclaim. Checks start after the supplied origin and observation times, within the review window. If price is already beyond the zone at entry or the start of the window, it must return to the zone or cross back before a fresh break counts. New edits and copied zones apply to future reviews. Saved reviews retain their original inputs.

The **AI second opinion** uses the same weighted baseline and may suggest a single hypothetical downgrade. It must cite a conflicting fact, opposing market direction or active rule. Python rejects unsupported citations. The opinion is part of the existing AI request and cannot change the official verdict. These initial thresholds are personal settings to evaluate against saved examples.

### Evidence classification

Python saves a versioned classification with each new trade review or setup assessment. The model and the **Input guide** use that same record. Expand **Four factors** to see the bullish and bearish rules and point limits saved with the review. Momentum’s supporting evidence label appears under its rule when available. **What shaped this verdict** labels the cited evidence separately from whether it supports or challenges your direction. For example, a rejection at resistance can confirm a price pattern while challenging a long setup.

- The four-factor strategy and confirmed H4 structure are primary signals. Score history and streaks describe persistence within the strategy. Momentum is supporting evidence already included in the score. Overlapping windows and repeated descriptions of one move add no extra votes.
- A latest eligible zone reaction can be directional. Earlier visits and proximity are reference information. A break of structure describes continuation at its own close. A change of character warns of a possible shift. Swing details and the consolidation check remain context.
- Daily and weekly closes provide supporting evidence. ATR and published releases describe risk. Schedules provide timing only. The forming candle is provisional and applies only to the overall verdict.
- A setup checks the proposed idea and optional plan. A trade compares the stated premise with the entry baseline and subsequent closes. Initial levels describe placement. They cannot establish whether the trader followed their plan.

The weighting applies to the specified components only. A classification alone adds no points. Existing fact roles and four-factor points still apply. Older reviews keep their original guide and are never reclassified on read.

### Forming H4 candle

New **Trade Coach** reviews and **live setup previews** with the practice quote enabled can capture the current OANDA midpoint candle. The server samples the unfinished bar before the cutoff and requires a fresh quote from the same H4 period. A closed market, missing candle, stale quote or gap after the last completed candle leaves this context unavailable. Historical setups never fetch a live candle. A setup keeps its preview prices when you select or edit zones. Refresh the preview before capture if you want a newer observation.

When the previous close and current open are inside or above support, a forming price strictly below the lower edge triggers **Possible break below support**. Resistance uses the opposite rule. An exact touch, a wick back across the edge, a gap open beyond the zone and an existing break under retest have separate labels. The app samples a moment in time. It does not monitor continuously or infer the order of highs and lows.

Open **Expand → Overall → Forming H4 candle** to see the captured candle, distance beyond the edge, body and wicks, provisional indicators and the hypothetical four-factor bias if the bar closed there. The overall assessment must cite any possible break as unconfirmed context. Official strategy scores, zone events and entry evidence still require completed candles. Refreshing a chart leaves the review unchanged.

## AI Second Eye

In **Trades** or **Setup evaluator**, generate a new AI review and choose **Expand**. AI Second Eye applies general trading principles to the evidence saved at the review cutoff. For example, matching averages can reflect overlapping candles. In a setup the AI questions the proposed direction before any assumed entry. In an open trade it compares the entry premise with what changed during the hold. Before the first new H4 close, confirmation remains pending.

Open **AI Second Eye → Overview** to read the interpretation and any condition to monitor. **Cited facts** lists the saved facts and IDs the AI referenced for this perspective, including the selected setup range when cited. The **Independent view** branch in the assessment tree links directly to this list.

Choose **View evidence and blind spots** to inspect the counterargument and the gaps in the evidence. Each has its own citations. Python checks the references and supplies the exact condition text. The AI’s interpretation can still be wrong. Economic events remain timing context only.

This adds no strategy points, trade instructions or additional model requests. The existing request uses more tokens. Older assessments retain their original format. Opening a saved review makes no AI request.

### Market structure, volatility and higher timeframes

In a new Trades AI Coach or Setup Evaluator review, open **Expand → AI Second Eye → Market data → H4 structure** to see the AI interpretation alongside the saved Python readings. **View H4 window** marks the latest confirmed swing pairs with dots and the latest classified break with a square. These calculations use the same completed H4 midpoint candles as the review, independently of the chart view and setup score window. Earlier reviews keep their original readings.

- **H4 swings** use up to 60 consecutive completed bars. A swing high must exceed both neighboring highs on each side. The inverse applies to lows. A swing becomes known only after the second following candle closes. The most recent two highs and two lows must both rise or both fall to establish direction. Ties or disagreement are mixed. Missing pairs leave direction unknown.
- **Persistence and timing** measure consecutive moves between highs and between lows in the same direction. The shorter run sets the label. One step is emerging, two are established and three or more are persistent. Swing age counts H4 closes since confirmation. Persistence measures repetition, without estimating a probability.
- **Swing breaks** use the first completed H4 close strictly beyond the latest previously confirmed high or low. Wicks and equal closes do not count. A break with the prior trend is a break of structure (BOS). A break against it is a change of character (CHoCH), which warns of a possible shift. A mixed or unknown prior trend gives neither label. Each swing can break once. The review saves the count and the last three classified breaks.
- **Possible consolidation** means the highest high minus the lowest low of the last six completed H4 candles, including wicks, is at most twice the Wilder ATR14 immediately before those six candles. A missing or zero baseline leaves the check unavailable. Persistence, break and range details give context to AI Second Eye and Overall. They add no extra directional votes or four-factor points.
- **H4 ATR14** uses up to 300 bars. True range includes gaps from the previous close. Wilder smoothing starts with the mean of 14 true ranges. The ratio compares the latest ATR with the mean of the previous 20 ATR readings, excluding the latest. It measures movement size in pips and awards no directional points.
- **Daily and weekly closes** are reconstructed from six H4 candles per New York session and every scheduled candle in each trading week. A normal week has 30 H4 candles. A week with one full FX closure has 24. Only periods ending by the saved close count. Three strictly rising or falling closes establish direction. Incomplete periods and gaps leave the comparison unavailable. No extra OANDA request is required.

### Official releases

**Official releases** shows the latest available result per source from the 45-day archive window. The app saves recognized numbers and official links from [Fed decisions](https://www.federalreserve.gov/feeds/press_monetary.xml), [ECB decisions](https://www.ecb.europa.eu/rss/press.html), [U.S. CPI](https://www.bls.gov/news.release/cpi.nr0.htm) and [U.S. employment](https://www.bls.gov/news.release/empsit.nr0.htm). The existing decision feeds capture notices while they are recent. A source the app missed can leave a gap. Economic calendar schedules still supply timing only.

The app checks BLS reports at most every four hours during calendar refreshes. If a release page is unavailable, the [BLS public API](https://www.bls.gov/developers/api_signature_v2.htm) supplies seasonally adjusted monthly CPI-U index levels or the unemployment rate. Python computes CPI change from consecutive monthly levels. The fallback labels possible revisions and records the observation time. The exact publication time is unknown. The reference month must have ended within the lookback. No new key is needed.

Each setup freezes the releases available at its original cutoff. For older setups, new assessments use only records already archived by that cutoff. Trade reviews freeze the observations available at review time, separately from the entry record. Source pages may subsequently change. If no results are available, the AI must return no news commentary. Otherwise its news commentary must cite available report IDs. The model receives no article bodies and has no broad news search, consensus forecasts or verified market reactions.

## Open-trade AI coach

### Saved evidence

In **Trades → AI Coach → Expand → Trade assessment → Zone comparison**, expand a level to compare rejections, breakouts, held retests and invalidated retests. New reviews include every observed pattern from the supplied origin through the review cutoff. The coach receives a compact timeline, the latest five visits with candle details and the last visit as it stood at entry. Repeated appearances of the same visit represent one interaction. Historical reactions to a corrected or later level are retrospective.

The confirmation close determines the period. A candle closing exactly at entry belongs to **Through entry**. A later retest can link to a breakout from before entry. The frequency is the number of matches per 100 observed H4 closes with a consecutive predecessor in the zone window. A dash means no eligible closes. These are descriptive rates. Only directional matches on the latest completed in-trade candle count as current price action. Zone evidence never changes four-factor points.

For origins older than the scoring history, a manual review can fetch up to 10,000 additional earlier H4 candles from OANDA, shared across zones. The coach saves them separately from the score inputs. Missing coverage is flagged as partial. A level without an origin has no pattern history. The trade chart keeps its own 160-candle lookback. This update applies to new open-trade reviews only. Existing reviews, setup assessments and journals keep their original evidence.

The **AI Coach** card sits beside the entry and full-trade score cards. Open a trade and choose **Review trade**, optionally add current observations or review-only support/resistance zones, then submit. Every click requests one AI review; chart polling and reopening history never call OpenAI. **Refresh coach** creates a new review with a new cutoff. Use **Edit trade → Add zone manually** to save additional support or resistance for the chart and future reviews. Each edit records its zone changes. Entry zones stay attached to the original entry evidence. Closed trades retain earlier reviews but cannot request new open-trade opinions. If an exit is entered retrospectively before a review's cutoff, that review is labeled post-exit context.

Python captures the immutable entry score, latest completed H4 factor results, changes since entry, up to 30 recent in-trade score rows, the equal-weight trade-to-date average, recorded initial stop/target, a fresh OANDA practice midpoint when available, and the supplied zones. Zone position, history, rejection, breakout and retest checks reuse the existing deterministic services. The entry's strategy version/revision stays fixed; unsupported versions and missing period candles stop the review. Forming candles stay outside all official scores. A stale/unavailable quote falls back to the timestamped last completed close. The model receives a bounded fact catalog, not unrestricted chart history or later review candles.

**Estimated pips at review** use a fresh midpoint at or after entry and by the review cutoff, even before the first H4 candle closes. If the quote is missing or predates entry, the coach checks the last completed H4 close. If that also predates entry, the price stays visible as historical context and the pip estimate reads **Unavailable**. A valid flat result still shows zero. Older affected reviews display a warning while the original AI text and archived request remain unchanged.

**Trades → AI Coach → Changes since entry** includes an expandable score history for new reviews. Python counts every completed H4 close after entry through the saved cutoff. The coach receives the original trade-to-date average, the counts of supportive, opposing, balanced and unavailable closes, the latest and previous streaks, and each factor's change count and most recent change. The most recent 30 closes include individual scores and factor points. The latest six also include the underlying indicator evidence. All remaining earlier closes are summarized in up to five consecutive, approximately equal groups with count, first and last net, average net and alignment counts. A missing score breaks a directional streak and makes its group average unavailable.

**Where the AI looks** distinguishes the earlier summaries from the individually scored closes. They describe the same trade as the full average and add no extra points. Previous reviews keep their original six-close window and saved results. A manual refresh creates a new review.

The **Trade assessment** tab shows two readings. **Four-factor alignment** uses the signed weighted net on the latest completed H4 candle. Positive favors a long, negative favors a short, and zero is balanced. **Price action** reports directional rejection, breakout and held-retest matches on that close across the supplied zones. Opposing zone matches produce a mixed reading. Missing zones or incomplete coverage are identified separately. Before the first in-trade close, the headline reads **Awaiting H4 close** and the alignment shows the entry baseline. Under **Expand → Trade assessment → Changes since entry**, each factor shows its most recent change of direction or point weight and how many consecutive in-trade closes it has held. The AI explains supporting and conflicting evidence, concerns and conditions to monitor. Earlier saved reviews retain their original assessment and method. All numeric evidence and conditions are Python-owned. Strict structured output validates reference roles, required context, conflicting facts, and numeric claims. Qualitative prose remains an AI interpretation and should be checked against the evidence. Profit/loss does not grade discipline; alignment is not a win probability. The coach uses the official event calendar. It has no general news feed, updated stop/target tracking, or order execution. It explicitly treats recorded management levels as initial, not confirmed current levels.

In **Saved reviews**, the page, selection and evidence update together. If a review fails to load, the previous selection stays visible. Retry the same page or select **Reload history**. After a connection drops during generation, **Reload history** looks for the matching request on the newest page. A retry with unchanged inputs reuses the request ID while the result is unknown. Once you recover a completed or failed review, the next submission starts a new assessment.

**Your trade premise** in a new open-trade coach review quotes the reason and relevant observations saved with that trade revision. Each check shows whether the saved evidence supports or challenges that part of the premise, whether confirmation is pending, or why it cannot be verified. Expand **Market evidence** to see the dated facts. Entry checks use the recorded fill and the frozen H4 entry reconstruction. An outside fill within 10 pips of the nearest saved support or resistance edge counts as near, including exactly 10 pips. The coach identifies fills inside a zone or on its boundary separately. When an eligible preceding H4 close and the fill are outside on the same side, it records whether the gap narrowed or widened. These observations describe location and add no strategy points. Later checks use completed closes through the review cutoff. Entry checks use the original trade and linked setup zones. Checks since entry use the latest corrections and label them as retrospective. Zones supplied for one review only affect its current price action assessment. An origin time enables historical zone checks. The card also shows how much net alignment has changed since entry. Earlier saved reviews keep their original format.

New inputs are current self-reports; they never rewrite entry notes, entry-time zones or scores. Reviews store the frozen source candles and calculations, strategy definition, calculation fingerprint, prompt/model versions, cutoff, notes, zones, fact catalog and validated result. Migration 5 adds `trade_coach_reviews` on startup without changing existing scores. Hash checks and SQLite triggers protect evidence/final results. Same-request retries return the saved attempt without another AI call; overlapping reviews are rejected. Interrupted requests expire after five minutes when a new request is submitted. Failures retain any captured evidence. Trade closure during a request prevents saving an active opinion; deleting a trade also removes its coach reviews and late responses cannot recreate them.

Routes: `POST /trades/{id}/coach-reviews`, `GET /trades/{id}/coach-reviews` (paginated) and `GET /trades/{id}/coach-reviews/{review_id}`. Hosted login and same-origin protection apply. The configured model uses medium reasoning, the existing timeout/no-provider-retry settings, structured output, a 6,000-output-token limit and `store=False`. No new dependencies are required. Offline tests use fake market/provider responses and isolated databases; they do not place trades or make paid AI calls.

## Supported market data

| Setting | Current behavior |
| --- | --- |
| Instrument | EUR/USD |
| Candle timeframe | H4 (four hours) |
| Provider | OANDA practice API |
| Prices | Midpoint, unsmoothed candles |
| Session | 5:00 p.m. on the previous date through 5:00 p.m. on the selected date, America/New_York |
| Required session data | Six completed H4 candles |
| Indicator history | 300 earlier candles |
| Indicators | EMA20, SMA190, Wilder RSI14, SMA14 of RSI14, and LazyBear Squeeze Momentum |
| Squeeze settings | Corrected formula; Bollinger Bands 20 / 2.0, Keltner Channels 20 / 1.5, true range enabled |

For example, a journal dated **2026-10-20** covers **2026-10-19 at 5:00 p.m. through 2026-10-20 at 5:00 p.m. New York time**. Daylight saving time is handled using that timezone.

Daily journals require a completed trading session. A closed session has no price change or score. Custom ranges omit scheduled closures and keep the selected end date's 5 p.m. cutoff.

## EUR/USD market hours

The shared calendar in `backend/market/hours.py` follows [OANDA US trading hours](https://www.oanda.com/us-en/trading/hours-of-operation/) and the [published FX holiday schedule](https://www.oanda.com/us-en/trading/holiday-trading-hours/). New York session dates label the closing boundary. The H4 grid stays anchored to 5 p.m. even when the last quote comes at 4:59 p.m. and the next session starts trading at 5:05 p.m. New York daylight saving changes are handled with the local timezone.

For Christmas 2026 the last scheduled H4 candle closes at 5 p.m. on December 24. The next H4 bucket starts at 5 p.m. on December 27, trading reopens at 5:05 p.m., and the first candle closes at 9 p.m. No artificial candles, points or zero returns fill the gap. Trade reviews, Today and setup captures retain the evidence cutoff and show the last completed data. Confirmed closures preserve consecutive trading candles for indicators, zone visits, retests, market structure and assessment rules. A missing scheduled candle still blocks a full trade score and the coach names the first missing opening in New York time.

The app uses a local list of verified full FX session closures for 2025 and 2026 plus January 1, 2027. It does not download schedule changes automatically. Check OANDA’s FX hours and update `CLOSED_SESSIONS` and the calendar tests when the broker publishes new exceptions. Public holidays with regular FX trading stay in the schedule. Any unpublished interruption or unusual shortened session that removes a normally expected H4 candle still triggers the data check.

## Today and intraday reviews

Use the left sidebar to choose a page. On desktop, **Collapse sidebar** switches to an icon rail and **Expand sidebar** restores the labels. The browser remembers your choice. Hover over an icon to see its page name. On phones and narrower screens, **Menu** opens the sidebar as a drawer. Selecting a page closes the drawer; Escape, the close button, or the backdrop also dismiss it. Unsaved-change indicators remain visible beside their pages, and navigation waits for active save/generation actions to finish.

The **Today** page follows the current EUR/USD trading session using completed H4 candles and the same four-factor rules as daily journals. It checks the backend once per minute while that page and the browser are visible, and refreshes when you return. **Refresh data** checks the session and scores, then reloads the chart’s 160 preceding candles and any forming candle, even if the session timestamp is unchanged. AI summaries have their own refresh button. Keep the backend running for these updates. OANDA marks each candle as complete or incomplete in its [candlestick definition](https://developer.oanda.com/rest-live-v20/instrument-df/).

Only completed candles contribute prices, indicators, and scores. All six slots remain visible: **Completed**, **Forming · score pending**, or **Upcoming · pending**. Before the first candle closes at 9 p.m. New York time, the page shows a waiting state and AI generation is disabled. Earlier candles initialize indicators and supply predecessor context, but do not earn points in the current session.

The **session-to-date average** gives each completed candle equal weight. For example, three bullish scores of 3, 4 and 3 produce 3.33/5 average bullish points and 66.67% rule alignment. Coverage remains **3 of 6 candles**, a separate measure. Pending candles are not zeros, and no outcome is forecast for them. Missing factor inputs on a completed candle withhold the average instead of dropping that candle. The latest completed candle's bias is separate from the provisional average. At six candles, the calculation matches the existing full-session average. Rule alignment is not a calibrated probability of future movement.

Session dates refer to the ending 5 p.m. New York cutoff. Tuesday after 5 p.m. normally belongs to the session ending Wednesday. During weekends and scheduled holidays, Today shows the last available session and the scheduled reopening. Unexpected provider delays display a warning and mark any previous data as potentially outdated.

**Generate AI summary** (or **Refresh AI summary**) is an explicit action. Ordinary data polling makes no AI calls and does not create saved journals. The summary uses a server-owned snapshot of the displayed completed candles and scores. A background refresh cannot alter its input. A new candle or revised evidence marks the existing summary as using older data, without replacing its text or your edits. The summary's cutoff and coverage stay visible. The AI receives the coverage and cannot cite a pending candle or substitute a full-session method for a partial review.

The Today AI summary uses scheduled events only for timing context. Its cutoff is the last completed H4 close. The server saves the schedule known by that close, covering the reviewed part of the session and the next seven days. It excludes release results and later calendar updates. Event timing never contributes points or changes the strategy direction. If the app first recorded a schedule after the cutoff, it can appear on the live page before it becomes available to a review. Coverage gaps are labeled. Price and strategy reviews remain available even without a recorded schedule.

**Save journal** saves that exact snapshot in the existing daily **Saved journals** library. Intraday entries are labeled with their cutoff and completed-candle count. Reopening, editing, restoring, or deleting them uses the existing daily-journal controls; their market evidence and scores never update automatically. Partial-session returns do not color a calendar day as though they were completed daily returns. A date with only partial entries still shows its entry count but has no full-session percentage; a completed saved snapshot can supply that day's percentage. Regenerating on Today creates a separate draft, not an overwrite of a saved review.

The backend shares successful Today polls through a 55-second in-memory cache, invalidated at candle/session boundaries. A manual refresh can use this same cache. Up to 64 immutable generation snapshots are retained for 30 minutes, and generation accepts only their server IDs plus optional notes. If the ID expires or the backend restarts, refresh Today and generate again. Existing generated/saved journals remain in SQLite. No new database tables, dependencies, or credential settings are needed for Today. Old daily and custom-range generation still require their full completed sessions.

## Automatic session journals

In **Saved journals**, turn on **Auto-save session journals** to start with the next trading session close. The setting defaults to off and applies to the current database. Enable it on the hosted app if you want Render to do the work while your devices are off. Enabling it locally as well runs a separate schedule with its own API usage.

After 5 p.m. New York time, the backend checks for all six completed EUR/USD H4 candles. It saves the current four-factor session average, chart evidence and a short recap calculated in Python. The calendar uses the session's New York end date, even when the backend saves later. Open, rename, edit or delete a **Session close** entry like any other journal. A complete journal for the same strategy version already saved for that day counts as the review. Intraday snapshots and written-strategy reviews stay separate.

The backend checks every 30 seconds, even with the browser closed. SQLite stores the next session so missed trading sessions since activation resume after a restart. If data is incomplete or generation fails, it retries after 5 minutes and then 15 more minutes. After three unsuccessful attempts it skips the date and moves on. The switch shows the most recent result. Switching off cancels scheduled saves, including any result still being generated.

## Fill missing dates in a month

In **Saved journals**, select a month and choose **Generate missing journals**. Review the count and click **Generate & save**. Only empty trading sessions whose 5 p.m. New York close has passed qualify. Any daily calendar entry, including an intraday snapshot or written review, covers its date. The calendar marks scheduled holidays as closed. Custom ranges are separate.

One month runs at a time. The server processes each date separately, even after you close the tab. **Stop remaining** skips queued dates and lets the current date finish. Saved entries stay available. The calendar reports incomplete or failed dates, and you can run the check again later. The monthly action works independently of the daily auto-save switch.

## Optional AI summaries

**Daily auto-save and monthly generation use no OpenAI credits.** Open one of these journals and click **Generate AI summary** to request a paid review of its saved market snapshot and four-factor results. The summary is saved once. A journal you have already edited keeps your text, with the summary available under **View saved AI summary**. The separate **Generate journal** form still requests AI when you click its generate button.

## Custom date-range journals

Open **Custom range journal**, choose a start and end date, and optionally add observations. Both dates are included. For example, **October 19–23, 2026** includes five trading sessions: **October 18 at 5 p.m. through October 23 at 5 p.m. New York time**, with **30 H4 candles**. The preview excludes weekends and scheduled holidays. The first and last eligible sessions set the actual coverage. A range must contain at least one trading session.

The initial limit is **31 calendar days**, including both endpoints, to bound provider requests and AI input size. This is an application limit. Each included session requires all six completed H4 candles. The selected end date's 5 p.m. New York cutoff must have passed even when it falls on a closed date.

Range generation currently uses **EUR/USD, H4, and the current built-in four-factor strategy**. Written-strategy mode and versioned strategy profiles remain available in daily generation. Indicators are calculated continuously from 300 warmup candles through the entire range, without resetting at daily boundaries. The two earlier completed candles support the first candle's consecutive-close, RSI-trend and momentum rules. Later days use the preceding candles in the range, including across regular weekend/DST breaks. Only data available by the range cutoff is used.

Every completed H4 candle has equal weight. Average bullish points are total bullish points divided by the number of range candles; bearish points are averaged separately, each out of five. Because each accepted day has six candles, this equals averaging the daily scores equally. Missing factor inputs withhold the overall average instead of dropping candles from the denominator. The final candle's **Range-end bias** remains separate. Alignment measures how strongly the chosen rules agree, not a probability of a future price move. **Range change** uses the first candle's open and last candle's close; it is not an average of daily returns.

The backend sends the full range snapshot, globally numbered candle evidence (`C1` through the final candle), all Python factor results, daily score summaries, and the official range average to OpenAI. The short journal uses **Range recap**, **Agreement and conflict**, **Directional consensus**, and **Concerns**. Its official figures and bias are rendered from Python results. The detailed tables show every range candle and scroll within bounded panels. The evaluation identifies this mode with `analysis_kind="custom_range"`, `rule_set.scope="custom_range"`, and `summary.method="range_average"`. The saved evaluation records the per-candle rule version in `rule_set.version`.

Click **Save journal** to add the result to **Saved custom journals**. That library lists date ranges and their stored market returns, with 20 entries per page. Opening an entry reuses its saved evidence without contacting either provider. Editing or restoring the text requires **Save changes**. The daily calendar and custom library have independent entries and deletion actions, while both use the existing SQLite database. Switching pages preserves current form inputs and unsaved journal edits; refreshing the page loses unsaved browser state.

## Interactive market chart

Daily journals, custom-range journals and Today include a three-panel chart using TradingView Lightweight Charts 5.3.0. The price panel overlays EMA20 and SMA190 on H4 candles. The other panels show RSI14 with its SMA14 smoothing and the saved LazyBear Squeeze Momentum histogram. Raw RSI14 is visible by default alongside the smoothed line. The RSI panel fits the visible readings and the applicable strategy levels. Dashed lines mark the outer thresholds and dotted lines mark the reduced-point boundaries. Trade reviews use the strategy saved with the entry score. The trade-entry chart uses the current strategy. These display settings do not change the saved strategy thresholds or calculations. Chart values come from the market snapshot; the browser does not recalculate indicators or strategy scores.

Click or tap a candle, use the selected-candle dropdown or arrow buttons, or select a time in the strategy table. The details card shows prices, indicator readings, squeeze state and saved Python factor results. The matching strategy row is highlighted. Drag horizontally or use the zoom buttons/pinch gesture. **Session only** (or **Range only**) focuses the reviewed candles. **Default view** shows all loaded candles with one extra zoom-out step and automatically fits the price, RSI and momentum scales. It keeps your candle selection and visibility settings. Today data refreshes preserve any zoom or pan changes you make afterward. A purple band marks the analyzed period. Time labels use America/New_York, including daylight saving time. RSI guides follow the saved rule version, and missing indicator values remain gaps.

New journal snapshots retain the last **60 completed warmup H4 candles** in an optional `chart_context` field. These are calculated in the existing indicator pass and require no additional OANDA request. They are for display only and are excluded from AI input and session/range scores. The two predecessor candles used for strategy rules remain unchanged. Saving preserves the chart history with the original evidence in SQLite; no database migration is needed. Older journals display their available saved history without fetching or recomputing it.

Today refreshes the chart alongside completed-candle data while preserving the chart's visible range. Forming and upcoming candles remain pending in the session slots. Before the first completed candle, the existing waiting state remains. The chart includes no provisional OHLC prices. Opening a chart or selecting a candle makes no OpenAI calls.

The chart code loads when a market review is opened. TradingView attribution and a link appear below the chart. Full candle and strategy tables remain available for keyboard access and detailed evidence.

## Trade setup evaluator

Open **Evaluate setup** in the sidebar:

1. Click **New setup** to load the EUR/USD H4 chart automatically. Choose a proposed direction and either **Now** or a historical cutoff. For a historical chart, enter the date and time in the device timezone shown beside the input.
2. Choose **Draw support** or **Draw resistance**, then click or tap two price boundaries on the price pane. Green and red bands fill the zone fields. Edit exact prices and names there, or remove a draft zone. **Cancel drawing** or Escape cancels the active tool. Manual price entry remains available if the chart fails to load. You can add up to eight zones and use five decimal places or equal prices for a single level.
3. Optionally **Pick origin … on chart** and select an H4 candle, or enter **Origin time** in the displayed device timezone, to analyze a zone's history. Drawing price boundaries does not infer its origin. Without an origin the band spans the displayed evidence and history remains unknown. H4/D1/W1 describes the chart on which you identified the zone, not an additional data feed. Add your chart observations below.
4. Choose **Market setup** (default) to review your direction, zones and strategy without an assumed entry. Choose **Planned trade** to include entry, stop loss and take profit. All three prices are required for a plan. Long plans require stop < entry < target. Short plans require target < entry < stop. Prices support five decimal places. **Capture setup** saves a fixed snapshot before any OpenAI request. It includes completed H4 candles, 300 warmup candles, indicators and settings, strategy version and results, code fingerprint, inputs, quote status, cutoff and retrieval timestamps.
5. **Generate AI assessment** interprets that snapshot. It presents support, conflicts, zone context, possible future conditions and missing confirmation. The existing strategy scores remain Python-owned and unchanged. A repeat assessment creates a separate record against the same snapshot; capture a new setup to use newer market data.
6. Reopen saved setups on the same page. Use **Edit setup** to save corrections as a new version. The original inputs and AI assessments remain available in the version selector. Use **Delete** on a saved setup or **Delete setup** in its opened view, then confirm **Delete permanently**, to remove all versions of that setup and their assessments. The confirmation identifies the title, direction and evidence cutoff. Your current form, journals and strategy profiles are kept.

**Reuse zones** is next to **Add zone** on both new and edited setups. Choose **Setups** or **Trades**, select a saved entry and check the levels to add. The picker opens on Setups here and on Trades in the trade forms. All eligible levels are preselected when they fit. Load older entries to find earlier records.

The picker checks setup cutoffs, trade entry times and the timestamps of corrected or added trade levels against the destination cutoff. Copies keep the price boundaries, original type, timeframe, critical flag and any origin or observation times. They are independently editable. The form skips matching levels, numbers conflicting names and keeps the eight-zone limit. Moving the cutoff earlier hides later copies and blocks saving until you remove them or adjust the cutoff. Capture recalculates zone history, patterns and dynamic roles using the destination candles. Copying leaves the source unchanged and makes no AI request.

**Upcoming events** shows the Fed, ECB and BLS CPI schedule for seven days from the setup cutoff, in New York time. Expand **Past 7 days** for recent scheduled events. The chart marks matching H4 candles. Use the **Economic events** selector to see the date and official links. The new and edit forms also have an expandable event list.

**Now** checks the same calendar cache as Trades when loading or refreshing the preview. **Refresh chart** updates the cutoff. Saving, reopening, editing and requesting AI keep the preview calendar fixed. Historical cutoffs use only local records observed by that time. Older setups can show an archived schedule when those records exist. Missing coverage means unknown events. Late schedule changes and results published or received after the cutoff are excluded.

When calendar data is available, each new AI assessment saves the schedule as required timing context alongside the selected score windows. Scheduled events cannot contribute strategy points, support or opposition. Scheduled CPI events provide timing only. Published figures appear separately under **Official releases**. The AI assessment remains optional.

**Fixed chart preview** — Loading the chart saves temporary server-owned evidence. Capture reuses those exact candles, indicator values, scores, strategy version and quote without fetching newer prices or recalculating the strategy. Zone geometry/history and optional trade-plan calculations are added from the supplied annotations. The browser sends inputs and a preview ID. **Refresh chart** replaces the preview and keeps your draft zones and plan. Changing the mode, cutoff or quote option automatically loads a new preview. Editing the plan keeps the current preview. Finalization time is recorded separately. Annotations made after loading are labelled accordingly. Preview capture is rejected if the calculation code changed or the preview expired. The preview keeps 300 earlier OHLC candles for zone history and the original session calculation. The same OANDA request includes 160 older candles to initialize indicators for the full setup score. These extra prices stay separate from zone history.

On a saved setup, choose **Hide future candles** at the start of the chart controls to end the chart at the last completed H4 available at capture. This also hides later indicators, forming candles and their chart markers. **Show future candles** restores the loaded review data. Later candles start visible. The browser remembers your choice per setup version. Chart visibility leaves your scores, event calendar and AI assessments unchanged.

**Full setup score** averages the four-factor scores for the 160 completed H4 candles immediately before the captured New York session and every completed H4 candle in that session. Three session closes give 163 equally weighted candles. Python uses the saved strategy version and keeps the original session scores. Forming candles, later review candles and live quotes never count. Before the first session close, the existing prior-session fallback supplies six completed candles with the 160 preceding them. Missing factor checks leave the full average unavailable.

Use **Evidence** on the first card to see the time range, each H4 close and the average. The AI assessment compares the full setup, selected custom range, captured session and latest completed H4 alongside the existing factors, zones, price action, observations and optional plan. Python supplies the scores and their relationship to the proposed direction. The windows overlap, so matching averages share evidence and add no extra points.

**AI setup assessment → Expand → Setup assessment → Saved range** shows how often completed closes supported or opposed the proposed direction, the current and previous streaks, and how each factor changed from the first scored close. The full setup and custom range have separate alignment counts when their starts differ. **Score history** shows the latest 30 individual H4 scores and up to five chronological summaries of all earlier closes. Each group includes its first and last close, count, average net, starting and ending net, and alignment counts. If any score is missing, the group average is unavailable. The latest six closes also include detailed indicator evidence. **Where the AI looks** marks both parts of the history on the chart.

For new assessments, Python checks the recovered factors against the captured scores using the saved prices and rule revision. Legacy setups with a selected reconstruction use the verified reconstructed window. Session-only reviews stay within their saved session. The history is saved with each assessment and cannot change the four-factor scores. Older assessments retain their original evidence.

**Custom range score** defaults to the latest completed H4 candle. Select **Start** on the second card and choose a New York date and opening time, or use **Pick on chart** and select a candle. The range includes that candle through the last captured close. Only captured opens are offered. Choosing a date starts at its earliest available open. **Latest H4** resets the range. This browser remembers the choice per setup version. **Evidence** opens the matching table.

Python computes each possible average from the frozen points when loading a setup. Changing the start makes no OANDA or OpenAI request and leaves the saved setup and its assessments unchanged. If earlier prices cannot be reconstructed for an older setup, its captured session candles remain available.

**Saved range** in each new AI assessment shows the original New York start, last captured close, candle counts and net scores. **Score comparison** explains how these windows relate to the setup. If you select a different start, **Use saved start** restores the latest assessment’s selection. Request another assessment to review the new range. Earlier assessments keep their original evidence. Assessments made before this change have no recorded custom range.

New previews save the full score, its price history and the earlier indicator readings. Capture, editing, reopening and changing zones preserve those results. For setups without a saved full score, `GET /setup-snapshots/{snapshot_id}/full-score` reconstructs the review using the original prices, session scores and strategy version. It only requests missing indicator warmup data from before the saved history. The card labels this result **Reconstructed**. This read leaves the saved record unchanged and may require OANDA access each time it is opened.

**Use current price as entry** switches to Planned trade and copies the displayed practice quote midpoint from the loaded chart. Check the timestamp and use **Refresh chart** first for a newer quote. Historical setups and previews without an available quote offer **Use H4 close as entry**. Edits reuse the saved reference. Copying sets only the planned entry. Refreshing the chart preserves the plan, while changing time or quote settings clears a copied entry. Switching back to Market setup keeps draft levels available until you save or discard the draft. Saving in Market setup mode omits those levels. Saved assessments derive their mode from the presence of a trade plan.

**Planned trade calculations** use Python Decimal arithmetic in `backend/setups/trade_plan.py` and EUR/USD's 0.0001 pip size. Risk distance is `abs(entry - stop) / 0.0001`. Potential reward is `abs(target - entry) / 0.0001`. Reward-to-risk is reward divided by risk. A long plan at 1.10000 with stop 1.09800 and target 1.10400 has 20.0 pips of risk distance and 40.0 pips of potential reward, or 2.00:1. The equivalent short example uses stop 1.10200 and target 1.09600. Python also records each planned level's position relative to supplied zones. Exact edges count as inside.

The plan, version `trade_plan_v1`, assumptions and calculated values are saved immutably with the setup. These are proposed price distances, not executed prices, monetary risk, position sizing or guaranteed fills. Spread, commission, financing and slippage are excluded. There is no minimum reward-to-risk rule and the ratio adds no strategy points. The AI must include the plan as context, cannot label it as a scoring factor, invent replacement levels or infer win probability from the ratio. Historical plans remain retrospective user annotations, never evidence that the levels were known or traded at the cutoff. Use **Edit setup** to add, remove or revise a plan while preserving the original snapshot.

Only candles whose close is at or before the cutoff can affect prices, indicators or scores. Session-to-date averages and latest-candle results remain separate. Before the first current-session candle closes, the evaluator explicitly shows the previous completed session as context. Scheduled closures use the most recent completed session. Historical captures are labelled reconstructions: today's provider history and zones entered later cannot prove exactly what was available or known then.

For **Now**, the optional read-only OANDA practice pricing request can add a tradeable bid/ask quote no older than 120 seconds at the evidence cutoff (chart load when using a preview). It stays frozen while you annotate; refresh the chart explicitly for a newer quote. Its midpoint is used only for zone proximity; it does not enter strategy calculations or represent an execution price. An unavailable, stale, malformed or future-dated quote falls back to the last completed H4 close. Historical captures never request a current quote.

Python computes above/inside/below relationships, nearest-edge distances in EUR/USD pips, last-close positions and candle-range overlaps. Zones and notes remain user observations. New snapshots also evaluate the candle rules below. A rule match records what happened at a particular close, not a forecast or ongoing confirmation. Suggested invalidation scenarios are conditional checks against supplied zone boundaries, not mandatory rules or automated exit instructions. No orders, backtest, win-probability estimate or discipline grading is included.

**Historical zone evidence:** new captures use `zone_history_v1`, `zone_patterns_v1`, and snapshot schema 4. `backend/market/zone_history.py` examines the already-saved 300 warmup candles plus the completed session; it makes no extra OANDA request. Only whole H4 candles opening at or after the origin and closing at or before the cutoff are eligible. The origin remains a user annotation, not independently verified formation time or proof that the zone was known then.

A visit is a consecutive group of candles whose ranges overlap the zone, including equality at its edges. It is not a count of individual intrabar touches. Scheduled closures, including holidays and DST weekends, preserve consecutive trading candles. Missing candles split groups and mark coverage partial; groups on either side of a gap might be the same real interaction. A group starting at the observation boundary is marked with an asterisk because it may have begun earlier.

The stored history includes observed groups, counts of closes above/inside/below, and events when the observed close position changes. A gap directly from below to above does not imply that the zone was touched. Followup movement is measured from the last overlap close across up to the next three completed non-overlapping candles, stopping at a new visit, unexpected gap or cutoff. Signed close change and the observed high/low excursions are price observations, not trade returns or confirmation labels. Ongoing visits have no followup yet; missing observations are never converted to zero.

In **Evaluate setup → AI setup assessment**, choose a custom start and generate an assessment. Choose **Expand** to read current and earlier assessments in a larger window. Opening this view uses no AI credits. **Close** or Escape returns to the card.

**Setup assessment → Zone comparison** explains how observed price reactions relate to the proposed direction, potential conflicts and missing confirmation. **Zone evidence** opens the underlying statistics and candle details. This is a review of a possible setup. The range start is a comparison boundary, even when you supply a proposed entry price.

**Before range** covers observed events closing at or before the selected candle’s opening time. **In range** runs from that candle through the last captured close. A retest can link back to an earlier breakout. Frequency counts matches per 100 completed H4 closes with a consecutive prior candle in the observed zone history. A dash means there were no eligible closes. The default custom range includes only the latest H4 candle.

Each new assessment keeps the comparison for its selected range. Python supplies all recorded pattern events, five recent visits with candle details, the last visit as it stood before the range and three recent close-position changes per zone. Visits spanning the boundary can appear in both views and count once. The saved cutoff applies even when later chart candles are visible. Origins older than the saved history show **Partial history**. Without an origin, the assessor can still use price position. Earlier assessments retain their original evidence. The prompt version is `setup_review_v8_zone_history`.

### Zone testing in Trades and Setup Evaluator

Set an origin for a zone, open **Zone history**, then expand **Zone testing**. Each row shows one completed H4 candle that overlapped the zone. Select its close time to locate it on the chart. Hovering over a candle or selecting it also shows its contact type for the selected zone or all zones.

| Contact | High–low range |
| --- | --- |
| Edge touch | Reaches the boundary without entering the interior |
| Penetration | Reaches inside the zone, including a range entirely inside, without covering both edges |
| Full span | Includes both edges, even when the extremes equal those edges |
| Line cross | For a single price, the low is strictly below and the high strictly above it. Ending at the line counts as a touch. |

Overlap is the portion of the candle range inside the zone, in pips and as a percentage of the zone width. A single price has no width. These ranges cannot tell the order of intrabar movements or prove a breakout.

**Sustained testing** begins at the third consecutive overlapping H4 close. The whole run counts as one visit, and the first two candles keep their original readings. A non-overlapping candle or unexpected gap resets the count. Scheduled closures preserve continuity. Forming candles and prices after the cutoff or exit are excluded.

Python stores these observations as `history.testing` (`zone_testing_v1`) in new captures. Older setups keep their saved evidence. Save a new version to evaluate the original cutoff. This phase adds chart and history details only. The AI inputs, reaction scores, critical-zone rules and strategy weights stay unchanged.

### Dynamic zone roles in Trades and Setup Evaluator

Give a zone an origin and open **Zone history** to see its original role and its role at the cutoff. Expand **Role history** to jump to the H4 candle behind a change. The chart shows support in green, resistance in red, a potential change in amber and unavailable role history in gray. A change takes effect at the close, so the band changes color on the next candle.

- A completed H4 close crossing below support starts **Potential resistance**. A later candle confirms resistance if the previous close was below the zone, the candle touches it and it closes below again. The same rules apply in reverse above resistance.
- The first six completed candles are the regular retest window. Tracking continues for as long as the available history allows. A hold from candle seven onward is a **Late retest**. Before confirmation, a close back through the far edge reclaims the prior role. After confirmation, another reversal needs its own break and held retest.
- Only completed candles from the origin through the cutoff or trade exit can change a role. An unscheduled gap interrupts tracking. Trade charts and coach reviews can cover different amounts of earlier history, so check the coverage when a role is unknown.

New setup captures and trade coach snapshots save the chronology under `role_history` (`zone_roles_v1`). The individual assessment and AI Second Eye receive the role at entry or the range start, the role at cutoff and up to five recent events per zone. **Zone comparison** shows this context. Earlier captures and reviews retain their saved evidence.

Role changes add no points. The original zone type still governs the pattern rules below, weighting and conditional overrides. For example, a hold on H4 candle eight can confirm resistance in role history while the original six-candle retest window remains expired.

**Rejection, breakout and retest rules:** `backend/market/zone_patterns.py` uses exact drawn boundaries (zero buffer) and completed H4 candles only. Edge contact counts as a touch; an exact-edge close remains inside. There is no candle-colour, wick/body-ratio, volume or extra indicator requirement. Original zone labels remain fixed:

- **Bullish support rejection:** the previous close is above the upper edge; the next candle's range overlaps the zone and it closes above the upper edge again. Bearish resistance rejection mirrors this below the lower edge.
- **Bullish resistance breakout:** the previous close is inside/below and the next close is above the upper edge. Bearish support breakout mirrors this below the lower edge. One close is sufficient; a wick is not. Already-outside consecutive closes are not repeated breakout events. A gap in price does not prove intrabar contact.
- **Retest held:** on a later candle within the next six completed trading candles, the previous close is on the breakout side, the candle overlaps the broken zone, and it closes on that same side. The breakout candle itself cannot be its retest. An inside close keeps the attempt pending; recovery from inside alone is not a held retest and does not reset its clock.
- **Attempt invalidated:** before a hold, a completed close beyond the zone's opposite edge ends the attempt. An inside/edge close does not. Six completed candles without a hold means **Window ended without hold**, not invalidation or a trade loss. The sixth candle can qualify; the seventh cannot qualify for that attempt.

A held retest is a dated event, not a promise that price will stay on that side. Later movement does not rewrite its past result. Missing source candles interrupt pending attempts and block cross-gap pattern inference; scheduled closures, including holidays and DST transitions, preserve trading-candle sequence. No origin or no adjacent completed pair yields unknown pattern evidence. Every event includes the prior/event candles, timestamps, direction and deterministic explanation; every breakout stores its retest-window outcome. Rule settings and source-code version are frozen with the setup. The preview and manual-capture flows use the same analyzer without altering four-factor calculations.

**Price-action rules** in Zone history shows the latest observed match, the latest retest attempt, all events with candle evidence, and clickable chart markers (REJ/BRK/RT). The AI receives a compact timeline of every saved rule match plus extra detail for the latest three events and breakout attempts per zone. Only a directional match on the latest completed candle can be a supporting/conflicting fact; older matches and invalidated attempts remain context. The AI may cite saved facts but cannot add pattern points or change labels. Existing snapshots remain unchanged and show their saved evidence; capture a new setup with an origin to add these rules. No database migration or new packages are needed for this refinement.

For setups with saved zones, the **Zone history** card beside the scores shows the selected price range, visit groups, overlapping candles and close counts through the saved cutoff. Choosing a zone updates the card, chart and full history together. Choose **Details** to open **Support & resistance · Zone history** in the group below the chart. Compare every zone’s range, reference distance, last H4 close and candle overlap at capture. When a practice midpoint was saved, it appears separately from the completed close. The selected zone’s visits, close-position changes and price-action events follow the comparison. **Market details & candles** is in the same group and shows the captured session only.

Zone history start squares and orange-red economic event dots share the lowest row of the price pane, directly under their H4 candles. They stack vertically only when they would overlap. Zone visits, close positions and price-action patterns stay beside the candles. The shaded session band marks the session start.

For setups with multiple zones, select **All zones** in either **Zone history** dropdown. Each observed zone has the same dashed gold boundaries and full-size markers as a single zone. Symbols stay visible. Hover over a candle to see its labels, or select it by click, tap or keyboard to keep the labels visible when the pointer leaves. Three or more identical zone markers share one symbol. The list above the chart shows each event with its zone ID and name. The expanded section provides shared close-position and pattern filters and separate details for each zone.

Select a single zone in either dropdown to focus on its boundaries and markers. As in Trades, green boxes show support and red boxes show resistance. Boxes start at the zone origin or the first displayed candle when no origin is set. Dashed box borders indicate levels without observed history. Boxes extend across any later candles shown for review. Gold boundaries and recorded zone events stop at the saved cutoff.

**Zone window** fits the selected history or the combined window when all zones are selected. Each zone keeps its own counts. Markers show the history start and visit starts. Close-position markers are optional. Setup charts display 160 preceding candles with indicators. Events outside that chart window remain available in the saved zone-history evidence. Selecting one shows an out-of-window notice. Saved setup reviews can also display 160 later candles, clearly separated from captured evidence.

Existing saved setups retain their original zone evidence on reopening and reassessment. To add an origin and analyze the saved candles, choose **Edit setup** and save a new version. Zone history needs no additional packages.

The AI receives a bounded catalog of those facts, the saved strategy definition and observations. Strict structured output selects existing evidence/condition IDs; validation checks roles, duplicate/unknown IDs, missing conflicts/zone/plan context and incomplete strategy data. Python supplies displayed numbers. Numeric inventions, malformed/refused/incomplete responses are rejected. Qualitative wording is still an LLM interpretation and should be reviewed against the evidence; schema validation alone cannot prove every sentence's meaning.

The additive SQLite migration runs on backend startup and creates a consistent backup next to the configured database named `<database>.before-setup-v1-<id>.db` before its first run. It adds `setup_snapshots`, `setup_evaluations` and migration tracking, without rewriting saved journals. Snapshot hashes detect changed evidence; database triggers prevent evidence edits and deletion outside the explicit setup-removal transaction. Keep both the database and backup on the persistent Render disk. Backups have the same private data as the original database and are not served by the app.

The chart feature adds migration 2 on startup: a `setup_previews` table with hashes and a trigger preventing evidence updates. Previews expire after 24 hours; new loads prune expired rows and retain at most 50 previews. Captured setups contain their own permanent copy and survive preview cleanup. Preview creation does not call OpenAI or add a saved setup.

Setup deletion adds migration 3 on startup. One transaction removes the snapshot (including zones and the optional plan) and every assessment. A running assessment blocks deletion with HTTP 409; an interrupted pending attempt older than five minutes can be removed. Deletion and assessment reservation serialize in SQLite, and a late result cannot recreate a deleted record. A minimal `setup_deletions` record retains only setup ID, capture request ID and deletion time to reject delayed capture retries; no evidence, names or AI content is retained there. Repeating a successful DELETE returns 204. Unknown IDs return 404. Existing immutable-update guards remain. Independent chart previews follow their normal expiry; existing backups are not rewritten. No new dependencies are required.

**Editing a setup.** Open the latest setup and choose **Edit setup**. You can revise the name, direction, plan, zones and observations. The edit chart shows the reviewed period and up to **160 earlier completed H4 candles** from the saved setup. The read-only `GET /setup-snapshots/{snapshot_id}/chart-context` endpoint uses older OANDA candles only to warm up missing indicator readings. The chart keeps the saved prices and original indicator values. If the older history is unavailable, you can keep editing and retry the indicators. The server keeps the original cutoff, quote, candles, four-factor strategy version and scores. It recalculates zone relationships and plan distances against that evidence. Use **New setup** to capture a different cutoff.

**Save changes** creates an immutable version. History lists one card per setup. The version selector opens previous inputs and their AI assessments. Request a new assessment separately for the revised version. Linked trades keep the version they originally recorded. An edit made after trade entry counts as retrospective input for that entry.

Only the latest setup version accepts new AI assessments. If an older browser tab tries to start one, the server returns HTTP 409 before calling the AI provider. Refresh setup history and open the latest version. Retrying an existing request on a previous version still retrieves its saved assessment.

Migration 4 adds `setup_versions` at startup. The first edit links the original and new snapshots without rewriting the original. `POST /setup-snapshots/{id}/revisions` accepts manual inputs and a request UUID. Concurrent edits to a superseded version return 409. Confirming deletion on the latest version uses `?all_versions=true` and removes the entire version history and its AI assessments together.

Migration 5 adds a nullable `score_context_json` column on `setup_evaluations`. It stores the range boundaries, score summaries, history source and any new citable facts before contacting OpenAI. A database trigger prevents edits, including while an assessment is pending. No earlier rows are backfilled.

The assessment request includes a request UUID and an optional timezone-aware `range_start`. The default is the latest completed H4 open. The server accepts only actual captured opens and computes the scores from saved points. For older setups with reconstructed history, the browser also sends a `reconstruction_key`. The server verifies the earlier scores against that fingerprint before the AI call. A mismatch requires reopening the setup. If only session evidence is available, the full score is marked unavailable. Retries reuse the original assessment and cannot switch its range.

The API provides `POST /setup-previews`, `POST/GET /setup-snapshots`, `DELETE /setup-snapshots/{id}`, `GET /setup-snapshots/{id}`, and `POST /setup-snapshots/{id}/evaluate`. Capture accepts an optional `preview_id`; omitting it retains the manual-input workflow. Write requests use client UUIDs for safe retries; overlapping AI attempts for the same snapshot are rejected, and interrupted attempts can be retried after five minutes. AI failures retain their saved evidence. The hosted app applies its existing authentication and same-origin write checks to these routes. Development continues to use the local API.

Implementation is separated into `backend/setups/models.py` (inputs), `backend/setups/evidence.py` (cutoffs and deterministic geometry), `backend/setups/trade_plan.py` (planned pip distances and zone positions), `backend/setups/storage.py` (durable records), `backend/setups/ai.py` (schema/catalog/validation), `backend/setups/api.py` (routes), and `SetupEvaluator.jsx` (UI). No new packages are required. Setup assessments use the configured OpenAI model with medium reasoning, no automatic retries, a 90-second timeout, and a 6,000-token budget.

Offline regression checks include historical/future boundaries, daylight saving time/weekends, unchanged scoring, quote validation, zone edges, immutable storage, migration backup, idempotency, failure recovery, AI references and the hosted access boundary. Chart checks cover drawing coordinates, origin selection, numeric edits, preview capture without a refetch, frozen live quotes, expiration/eviction, migration compatibility, client evidence injection, exact long/short plan arithmetic, invalid/partial plans, legacy retries and saved plan AI context:

```bash
cd backend
python -B -m unittest discover -s tests -t .
cd ../frontend
node --test tests/*.test.js
npm run lint
npm run build
```

## Manual trade log

Open a saved setup and choose **Record trade** to retain its strategy calculations, applicable strategy version, zones, market evidence and proposed plan with the trade. If there is a proposed plan, its prices prefill the form: verify the actual entry fill and initial stop/target you used. Entry time and reason must be entered explicitly. Alternatively, use **Trades → Record trade** for a manual entry without a market snapshot. This version supports EUR/USD H4, one entry and one full exit, with no order execution. Recording or reopening a trade makes no provider calls; historical reconstruction is an explicit OANDA action.

**Trades → Record trade** includes an optional EUR/USD H4 chart. Enter the actual fill price and time in the form. Pick **Initial stop** or **Initial target** with one tap on the price pane. Choose **Draw support** or **Draw resistance**, then tap two prices in either order. The selected candle’s OHLC buttons also work for both boundaries. **Chart around** loads a historical window with up to 160 bars on either side of the selected bar opening. Current windows include the forming candle when available.

The **Support & resistance zones** card sits between the initial stop and target fields and the entry reason. Use **Add zone** for manual levels, or expand **Edit zone** to update a drawn level. After entering the trade time, choose **Pick origin on chart** and tap an H4 candle that closed by entry. You can also enter the origin manually or leave it blank. Linked setup zones are read-only.

**Save trade entry** keeps the drawn zones with the trade. The trade timeline displays them, and the coach uses them alongside linked setup zones by default, up to eight distinct zones in total. A supplied origin enables historical zone checks. These are self-reported annotations made at logging time. Four-factor points still come from the existing candle and indicator calculations.

On **Trades**, the **Zone history** card starts with all saved levels for the trade. Select one zone to focus the chart, or select **All zones** to compare them. **Evidence** opens **Support & resistance · Zone history** below the chart. Inspect visit groups, close-position changes, rejections, breakouts and retests. Select an event to jump to its H4 candle. Use **Add or edit zones** to set an origin on a manual level. Levels without origins remain chart references.

History starts at the first whole H4 candle at or after the origin, limited to the 160 candles before entry and completed trade candles. Open trades update with the chart. Closed trades stop at the last completed close at or before exit. Colored reference bands can extend beyond this cutoff. Gold boundaries and history events stop at the observed window. Current corrections and added levels are retrospective. They do not change entry evidence, strategy scores or saved coach reviews. This view needs no additional price requests or AI calls.

Record direction, actual entry price/time and your entry reason. Name, initial stop, initial target and support/resistance observations are optional. A missing stop or target remains missing; no level is inferred. Times are entered in your device's displayed timezone and stored as UTC. Future timestamps and exits before entry are rejected. Open a saved trade and select **Edit trade** to correct these details or a recorded exit. The full-page editor shows the loaded trade candles alongside the form on wide screens. If the timeline is unavailable, it requests a chart around the recorded entry. If the chart cannot load, you can retry it or edit the fields manually. Use the chart to pick an initial stop or target, or draw support and resistance for future reviews. Actual fills and timestamps stay manual. **Add or edit zones** opens the same editor with only zone controls.

**Reuse zones** in the trade form lets you select levels from saved trades or setups. Choose **Trades** or **Setups**, pick a source, then check the levels to add. The picker skips levels already on the trade, numbers conflicting names and counts linked setup zones toward the eight-zone limit. Copies retain the original type, prices, timeframe, origin, observation time and critical flag. You can change each copy independently. The trade calculates its own history and dynamic roles from its candles.

- **Record trade** uses the entry time. Enter it first. The copies become self-reported entry zones. Copying levels does not link a setup or establish when you first knew about them.
- **Edit trade** and **Edit chart zones** add levels for future reviews. The cutoff is the time the picker opens for an open trade, or the exit time for a closed trade. The original entry and saved assessments stay intact.
- **AI Coach** can use copies for one review. Clear **Use zones saved with trade** to open the custom zone controls. This leaves the trade unchanged.

The picker uses the latest saved setup version at its evidence cutoff. Trade sources use the entry time and active levels, including linked zones. A correction or added review zone is available from the edit that introduced it. Removed levels and deleted trades are excluded. The picker reads saved data without requesting market data or generating an AI review.

Select **Edit zone** on a manually recorded entry zone to correct its name, type, prices, timeframe or origin. Its origin must be at or before entry. Choose **Pick origin on chart** and tap a completed H4 candle or use the candle selector and **Use selected candle as origin**. The origin is the candle’s opening time. For entry corrections the candle must have closed by entry. Later review zones can use any completed candle on the chart. You can also enter the time manually. **Remove** takes the zone off the current chart and **Restore original** brings back the logged values. Save the trade or zones to apply your changes. Linked setup zones remain read-only. New levels drawn after entry are saved separately for future reviews. The eight-zone limit applies to active zones across all three sources.

**Entry reasoning & observations** keeps the original zones. **Edit history** shows each change with the previous value and timestamp. Corrections recalculate the result and update the chart. For the same entry cutoff, the corrected trade reuses its saved entry candles. If both times stay the same, it also reuses any saved closed-trade market scores. Changing a cutoff rebuilds the affected analysis. Each earlier AI review keeps its evidence and is labeled when the trade has since been edited. Changing a live position’s current stop or target is distinct from correcting its initial plan.

For a linked trade, the backend copies the server-owned setup inside the same transaction as the trade save. The setup cutoff must be at or before entry; all retained candles and reference times must be at or before that cutoff. The entry copy is hashed, never refreshed, and survives deletion of the original setup. A live setup captured and finalized before entry is labeled **Setup captured before entry**. Historical reconstructions or setups saved after entry are labeled **Retrospective context** and do not establish what was known at entry. Manually entered reasoning and observations are self-reported and may have been logged later. AI assessments are not copied; this first version preserves the underlying setup evidence and proposed plan.

After the position is closed, enter the actual full exit price/time. Python calculates signed pips with Decimal arithmetic: `(exit - entry) / 0.0001` for a long trade, reversed for a short. R is signed pips divided by the original entry-to-stop distance in pips. For example, a long entry at 1.10000, initial stop at 1.09800 and actual exit at 1.09900 records **−10.0 pips / −0.50 R**. A missing initial stop leaves R unavailable. Actual exit fills can exceed a stop or target; results are never capped to planned levels. Pips and R describe price movement using entered fills; separate commissions, financing and fees are not deducted, and monetary P&L is not calculated.

**Trading discipline** is a separate self-review: Not reviewed, Followed my plan, or Deviated from my plan, with notes. No mandatory checklist has been defined yet, so the app does not infer compliance from strategy bias, score or outcome. A losing trade can correctly remain **Followed my plan**. Updated reviews append to the history; a stale browser cannot overwrite a newer review. AI discipline reviews can be added after this log contains useful evidence and personal rules have been defined.

An additive migration runs on startup and creates `trades`, `trade_exits`, `trade_reviews` and `trade_schema_migrations` in the existing SQLite database. Original records stay immutable. Trade migration v6 appends corrections and their associated analyses and final scores. Self-reviews append, and all mutations use transactions and request IDs to prevent duplicate saves. No existing tables, strategies, credentials or dependencies change. Hosted routes use the existing login and same-origin write protections. Keep the database on the configured persistent disk and include it in normal backups.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/trades` | Save an entry and optional independent setup copy |
| GET | `/trades?status=all&limit=20&offset=0` | List trades; status can also be open or closed |
| GET | `/trades/{id}` | Reopen saved entry, evidence, exit and review history |
| POST | `/trades/{id}/edits` | Save a correction to an open or closed trade using the expected trade revision |
| POST | `/trades/{id}/close` | Save one actual full exit and Python outcome |
| POST | `/trades/{id}/reviews` | Append a self-review using the expected review revision |

Offline tests cover long/short/flat and fractional results, missing stops, entry/exit validation, duplicate requests, concurrent setup deletion, snapshot preservation, future-data rejection, review conflicts, immutability, restart persistence, migration compatibility, hosted authentication and same-origin protections. Frontend checks cover setup handoff, input validation, timezone ordering and separation of outcome from discipline.

## Four-factor trade comparison

Python compares the recorded long or short direction with the four-factor results. A linked trade retains its saved setup evidence. Entry scoring and AI Coach use a separate reconstruction based on completed H4 candles available at the recorded entry time. The reconstruction stores its market inputs and strategy version. Opening the trade again reuses that evidence.

Migration **trade v2** adds `trade_strategy_analyses`, with one immutable record per trade/evidence source, a payload hash bound to the original entry-evidence hash, and update/delete guards. It leaves existing entries, exits, reviews and setup snapshots untouched. `POST /trades/{id}/strategy-analysis` accepts only a request UUID and `source` (`saved_setup` or `entry_time`); the server owns the recorded direction and cutoff. Long provider requests run outside database write transactions; concurrent completions store one result and cannot replace it. Existing hosted authentication and same-origin protections cover the endpoint.

Offline tests cover actual long/short direction, mixed session histories, missing versus neutral readings, reduced points, saved rule versions, future-data rejection, exact H4 cutoffs, rollover/weekend/DST timing, immutable reconstruction, old trades, source deletion, provider failure/retry, concurrent requests, request conflicts and authenticated same-origin access. Market and strategy calculations are unchanged.

## Entry and full-trade scores

Opening a trade displays two independent Python-calculated summaries above the chart:

- **Entry score:** supporting and conflicting points from the single latest completed H4 candle at or before the recorded entry. Bullish points support a long; bearish points support a short. The underlying bullish-minus-bearish net always describes market direction. Open **Evidence** on the card to see that candle’s four factors, point values and cutoff.
- **Full trade score:** the equal-weight average of every completed H4 candle whose close is strictly after entry and at or before the recorded exit. Bullish and bearish points are averaged separately; net is average bullish minus average bearish. Open positions show **Trade-to-date score**, refreshing every minute while visible. A candle closing exactly at entry belongs only to the entry context; one closing exactly at exit counts in the trade average.

The entry-containing candle counts if it closes while the trade is open, using its full H4 prices (including prices before entry). A candle closing after a mid-bar exit is excluded, even when the chart displays it. Forming candles and the chart's preceding/post-exit review context never enter the average. No completed closes means **Unavailable**, not zero. Missing scheduled candles cause a visible retryable error; a valid saved entry score remains visible. Missing indicator inputs withhold the average rather than counting as zero. These scores measure rule alignment, not profit, discipline or win probability; there is no new pass/fail threshold.

Open trades also show **Today’s session score** between the trade-to-date score and AI Coach. It uses the Today page’s Python average for the 5 p.m. to 5 p.m. New York session, including completed candles before entry. The card refreshes every minute while visible. The card’s **Evidence** button opens a table of completed H4 closes, bullish and bearish points, net scores and directions, with the session average below the candle rows. Before the first close the score is pending. During closures the card identifies the last trading session.

The entry and full-trade score cards each have an **Evidence** button that opens the breakdown and moves keyboard focus to the corresponding section below the chart. The trade overview places direction/status beside the title: Long is blue, Short red and Open amber. It shows **Pips** after Initial target, followed by **Duration** in full elapsed days and hours (including weekends). Closed durations use the recorded exit; open durations update every minute while the page is visible, without market requests. Trades shorter than an hour show **<1 hour**. Open trades display a provisional entry-to-latest-chart-midpoint estimate that refreshes with the chart every minute. Python uses the same signed pip calculation as closed trades, reversed for shorts. The price timestamp is displayed; when only a completed candle is available, it is labeled **Last H4 close** instead of live. Missing/failed prices stay unavailable, never zero. This estimate excludes spread/fees and is not a broker liquidation quote. Closed trades always show the saved entry-to-exit pips; later chart prices cannot alter that result. No estimate becomes a recorded exit or changes strategy scores.

**Entry & full-trade score evidence** below the chart shows the entry's four factors, exact cutoff, and every candle included in the trade average. The existing versioned four-factor weights, thresholds and reduced points are unchanged. Full-period calculation uses the saved entry strategy definition and 300 earlier completed warmup candles, with no data beyond its cutoff. Retrospective entry reconstruction remains labeled; it does not establish what the trader knew at entry.

`POST /trades/{id}/scores` accepts only `{}`. The server owns entry/exit times, strategy version and points; there are no AI calls. Existing login and same-origin protections apply. Trade migration **v4** adds `trade_score_snapshots`. The first successful closed-trade calculation is immutable, hashed and bound to the saved entry evidence, entry analysis and exit. Reopening reuses it without provider calls. Open averages remain provisional and are recalculated; the entry evidence stays fixed. Long provider requests run outside write transactions, with closure/deletion rechecked before saving. Explicit trade deletion also removes its score snapshot. Restart the backend to apply the additive migration.

Offline tests cover entry versus session scoring, long/short alignment, close boundaries, no eligible candles, missing data and retry, forming/future-price exclusion, multi-session/weekend/DST averages, frozen final results, migration, authentication, concurrent closure/deletion and duplicate calculations. Frontend checks reject stale or mismatched responses and distinguish unavailable values from zero.

## Trade deletion and collapsible history

**Trade history** is collapsible; its heading keeps the current filter's count visible while the selected trade remains available below. Each history card has a **Delete** button, also available in selected-trade details. A confirmation names the trade and explains that deletion removes its entry, exit, reviews, copied evidence and saved comparisons. Unsaved exit/review changes are explicitly warned about. Cancel and Escape leave the record intact; failed requests keep the dialog available for retry. Deleting this record does not close any broker position.

`DELETE /trades/{id}` atomically removes the trade and its children. Migration **trade v3** retains only the deleted trade ID, original save-request ID and deletion timestamp in `trade_deletions`. These identifiers make deletion retries idempotent and prevent a delayed original save from recreating the record. Source setups, journals, profiles and other trades are untouched. Existing update guards remain, and direct SQL deletion without an explicit deletion marker is still blocked. A failed transaction rolls back child removal and the marker together. Existing hosted login and same-origin write protection apply. Restart the backend to apply the migration automatically.

## Extended chart context

Market charts request up to **160 preceding H4 candles** with EMA20, SMA190, RSI14, RSI-based SMA14 and Squeeze Momentum. Completed daily/custom-range journals, saved partial journals, saved setups and saved trade comparisons also request the **first 160 available later candles**, or fewer when recent. Today and live setup previews also show the current forming H4 candle as separate, unscored display context. Historical setup previews do not reconstruct partial candles from later full-candle prices. Later context can include a clearly labeled forming candle; use **Refresh chart context** to update it. Chart selection labels these rows **After review**, outside the shaded review period, with no strategy score.

`GET /chart-context?before_at=...&after_at=...` is a bounded, authenticated read-only display endpoint. `after_at` is omitted for live previews. Live views instead pass `forming_at`; only a currently incomplete provider candle containing that time is accepted. Later review context and live forming context are mutually exclusive. It calculates preceding indicators using 300 additional completed warmup candles (460 earlier bars in total); subsequent context also has its own warmup. Thus SMA190 is available at the left edge. Shared indicator formulas and the original analysis warmup are unchanged. Saved central OHLC/indicators, strategy versions, scoring, AI inputs and snapshots are never updated by this endpoint. Existing saved price/indicator pairs are retained where present; legacy raw-only context uses coherently retrieved price/indicator pairs. Additional history can reflect provider revisions and is explicitly display-only.

The UI caches bounded context briefly, cancels obsolete requests and preserves the original chart if extra retrieval fails. The initial expanded view fits all context with the existing extra zoom-out; later refreshes preserve the view. Zone evidence older than the displayed window remains in the evidence list. Offline tests check time bounds, full indicator initialization, forming candles, DST, immutable central evidence, score isolation, deletion rollback, retry/concurrency safety, migration and authentication.

### Forming candle display and compact trade layout

The forming H4 candle has an amber outline and a hollow gray circle marker, a **Forming · provisional** label, a refresh timestamp and provisional EMA20, SMA190, RSI14, RSI-based SMA14 and Squeeze Momentum readings. Chart display data stays separate from the frozen observation captured by the server for eligible trade and setup reviews. Today can display it even before the first session candle closes; all six scores stay pending and AI generation stays disabled until completed evidence exists. Today refreshes its forming context with its normal minute refresh. Live setup previews can refresh chart context while retaining their captured assessment; reload the preview after its H4 window closes. Forming candles cannot be selected as a zone's historical origin.

Saved journals, saved custom ranges, saved setups and closed trades keep their existing **160-candle post-period limit**. Their forming candle is shown only when it falls within that window; old windows are never extended to today. These review charts refresh on opening or manual refresh. Open trades retain their minute polling. Historical previews never use a later completed candle as though it were the partial candle available at the cutoff. Provider closure or missing provisional data results in no forming candle, not fabricated prices. Refresh failures are visible; the last loaded chart can remain with its original timestamp.

Opening a trade automatically collapses Trade history. The compact overview keeps direction/status, actual entry/exit prices and timestamps, initial stop/target and the recorded result together. Expand **Entry reasoning & observations** beneath the score cards, above the chart, to review the trade’s saved notes and zones. Chart notices are condensed into a status row; full timing, fill details and explanations remain under **Chart details & timing**. Missing market data and refresh errors stay visible.

## Trade timeline chart

Opening a saved trade loads a separate **Trade timeline** through `GET /trades/{id}/timeline`. It shows 160 earlier completed H4 candles plus every available candle from the entry onward. Open trades include the current forming candle and refresh every minute while Trades is visible. Hidden tabs/pages stop polling; switching trades aborts the old request. Refresh failures retain the last successful chart with an explicit outdated-data message. Closed trades include the first **160 available H4 candles after the exit candle**, or fewer when the exit is recent. This is the first 160 after exit, not the latest 160 today. A forming candle can appear provisionally within that limit. Closed trades refresh only on opening/revisiting or **Refresh chart**; once all 160 are complete, the window stops growing.

Entry and exit arrows identify the containing H4 candles, with exact recorded times and actual fill prices listed above. An exit exactly at a candle close puts the next candle in after-exit context. A mid-candle exit includes its full H4 candle, explicitly labeled as containing post-exit prices. If that candle is still forming, refresh after its close to see the completed bar. The purple trade-period shading and **Focus trade** view end at the exit candle. Later candles are labeled **After exit**, and their count is displayed separately; they never affect the trade result or entry assessment. Entry candles can also include prices from before entry. Event times in market gaps are shown without placing a marker on an unrelated candle. Midpoint chart prices need not match actual broker fills.

This is display-only post-entry market context, fetched from OANDA on request. Its provisional indicator readings never receive strategy points, never enter AI requests and never overwrite entry snapshots, saved comparisons, results or reviews. It reuses the existing deterministic indicator formulas with 300 completed candles before the 160 displayed preceding candles for indicator warmup. Timeline retrieval itself makes no database writes. Historical provider revisions can change this chart on a later retrieval; frozen entry evidence remains separate. Saved exits are rechecked after fetching so an exit recorded during an open refresh changes the returned chart boundary.

Backward pagination covers the full trade, up to 10,000 H4 candles, with a separate bounded forward request for after-exit context; longer trades fail visibly rather than silently truncating. Missing scheduled candles are reported without synthesizing prices, and weekends/New York daylight-saving changes are handled separately from gaps. This endpoint uses the existing hosted authentication. It does not execute orders or create AI calls.

Offline timeline tests cover forming-bar opt-in, OHLC validation, post-entry continuity, exit boundaries, same-bar trades, weekend/DST gaps, pagination, immutable entry evidence, concurrent closure, provider errors and event-marker placement. The chart uses the full-width Trades layout, with Trade history above the selected trade. The app container fills the browser width instead of using a centered 1,382-pixel cap, while preserving the sidebar and mobile navigation.

## Backend layout

Run local backend commands from `backend/`. The app imports each feature by its package name, such as `from market.strategy_rules import evaluate_strategy`.

| Location inside `backend/` | What lives there |
| --- | --- |
| `main.py` and `hosted.py` | FastAPI startup, journal routes and the authenticated Render app |
| `database.py` | Shared SQLite connection, journal records and strategy profiles |
| `market/` | OANDA data, indicators, four-factor rules, Today, chart context and zone analysis |
| `journals/` | Evidence validation, summaries, date ranges, scheduled journals and monthly generation |
| `setups/` | Setup previews, saved snapshots, trade plans and AI assessments |
| `trades/` | Trade records, edits, scores and timeline analysis |
| `trades/coach/` | Coach reviews, trade premise checks and supporting evidence |
| `events/` | Economic calendar and release schedules |
| `tests/` | Offline backend tests |

The local database defaults to `backend/data/journal.db`. The connection checks, `.env` and `.venv/` stay directly in `backend/`.

## Local setup

These commands assume macOS or Linux and that you start in the repository root. Setup has been used with Python 3.13 and Node.js 24. The installed Vite version requires Node.js 20.19+ on the 20.x line, or 22.12+.

You need Python 3.13, Node.js with npm, an OpenAI API key with API access, and an OANDA practice account with v20 API access and a token.

### 1. Install backend dependencies

```bash
cd backend
python3.13 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

If the backend virtual environment already exists, activate it and install dependencies as needed; there is no need to recreate it.

### 2. Configure the backend

From `backend`, create a local configuration file for a new installation:

```bash
cp -n .env.example .env
```

If you already have a configured `backend/.env`, keep it. The command above does not overwrite an existing file.

Edit `.env` and replace the credential placeholders:

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Your OpenAI API key |
| `OPENAI_MODEL` | Optional model override for all AI features. Defaults to `gpt-6.2-sol`. |
| `OANDA_API_TOKEN` | Your OANDA practice API token |
| `OANDA_ACCOUNT_ID` | Your OANDA practice account ID |
| `OANDA_API_URL` | Must be `https://api-fxpractice.oanda.com` for the current implementation |

The backend loads this file automatically. Restart the backend after changing its configuration. Keep real credentials in `.env`, which is ignored by Git; commit only the placeholder `.env.example`. The frontend does not need API keys or a Python virtual environment.

Journal generation, setup assessments and trade reviews use **GPT-6.2 Sol with medium reasoning** by default. For an existing installation, set `OPENAI_MODEL=gpt-6.2-sol` in `backend/.env` or remove that line to follow the app default. A model exported in the backend terminal takes precedence over `.env`. Restart the backend after changing the setting. Render has its own [environment settings](docs/render-deployment.md).

The OpenAI request allows up to 8,000 combined reasoning and output tokens, with a 90-second client timeout and no automatic retries. These are starting limits, not a guarantee that every strategy will complete within them. Incomplete responses are rejected without staging a new draft. The grounding rules, indicators, and saved journals are unchanged by the model switch. Compare generated rule assessments against the market evidence; changing models does not itself establish improved accuracy.

### 3. Start the backend

In a terminal, from the repository root:

```bash
cd backend
source .venv/bin/activate
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Open [the API status page](http://127.0.0.1:8000/) or [the interactive API documentation](http://127.0.0.1:8000/docs). The database is initialized automatically on startup.

### 4. Start the frontend

In a second terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open [the journal app](http://127.0.0.1:5173/). On later runs, dependencies only need reinstalling when they change.

Keep both terminals running while using the app. The frontend currently calls `http://127.0.0.1:8000`; the backend allows frontend requests from localhost or 127.0.0.1 on port 5173. `--strictPort` prevents Vite from silently moving to another port.

## How generation and saving work

The **Generate journal** form groups session settings, strategy rules, and optional observations into separate panels. Session settings show the fixed EUR/USD pair, 4-hour timeframe, and 5 p.m.–5 p.m. New York window. **Strategy evaluation** defaults to **Four-factor strategy v8 · Session average**. Its fixed definitions are loaded from the backend. **Written strategy · AI review** retains the editable text workflow without calculated points. **Saved strategies** opens Strategy profiles, where **Use in journal** copies the saved rules and evaluation method into the form. Written copies can be customized; scored rules remain fixed for their version. The rule and note fields show their existing 10,000-character limits.

Generation disables the form controls and shows a waiting message. Required-field and generation errors appear beside the Generate button, while your inputs remain available for correction or retry. A successful request opens the journal reading view below the form.

1. The frontend sends the selected date, strategy, optional observations, and selected `rule_set_id` to the backend. For a scored request, the backend replaces client-supplied rule text with the canonical definitions for that version.
2. The backend fetches OANDA candles, validates the session, and calculates indicators using earlier history. It excludes candles that finish after the session cutoff.
3. `backend/journals/grounding.py` builds a session-specific catalogue labeled `C1` through `C6`. The market snapshot also retains two preceding completed trading candles (`previous_candles`, labeled `P-1` then `P0` in scored evidence). The `previous_candle` field remains an alias of P0 for earlier consumers. The remaining warmup candles are used for indicator calculation rather than sent individually to OpenAI.
4. For the scored strategy, `backend/market/strategy_rules.py` evaluates all four factors on each candle and calculates points and bias. OpenAI receives the complete market snapshot, evidence catalogue, Python evaluation and a compact `summary_context` derived from the actual session candles. It returns four short commentary sections with references to calculated results. `backend/journals/scored_journal.py` rejects mismatched price direction, scoring method, overall bias or final-candle bias, as well as invalid references, invented figures and oversized responses. Python inserts the actual price change and official consensus figures. The AI cannot award points or override the calculated direction; its qualitative interpretation still needs review. For written strategies, the original grounded AI interpretation continues to select assessments and bias.
5. A valid draft, its original market evidence, and any rule evaluation are staged in SQLite. Clicking **Save journal** creates a saved journal. Later text edits preserve the original draft, strategy, market snapshot and calculated results.

Reopening a saved journal uses its stored snapshot without fetching OANDA data or generating another AI response. Updating a strategy profile does not change the strategy stored in an older journal. Candle labels are generated for each session; they are not separate database candle IDs.

The **Strategy profiles** page places the saved-profile library beside a larger rule editor. Each profile explicitly stores its evaluation method. Existing profiles retain their saved method and rule version. The evaluation selector offers only **Four-factor strategy v8 · Session average** and **Written strategy · AI review**. Existing v1 through v7 profiles remain visible and retain their saved rules. Edit one and explicitly choose a current method before saving or reusing it; it is never silently converted. The backend retains legacy handling for existing clients and stored records, while its current preset catalogue lists only v8. The selected profile is highlighted, character counts show the existing limits, and an unsaved-changes label distinguishes edits from saved rules. **New profile** and **Edit** move focus to the editor. On smaller screens the library and form stack vertically. Save feedback appears beside the form actions; switching pages keeps your edits, and **Use in journal** copies only saved rules and their evaluation method.

Generated and saved journals share a reading view with a dated session header, market price summary, and clearly separated journal sections. Use **Edit** to change the original text and **Read** to preview it; switching modes does not save or rewrite the journal. **Save journal** saves a new draft, while **Save changes** updates an existing entry. **Restore AI draft** restores the original text in the editor and still requires saving. Opening a journal brings its header into view; **Back to calendar** returns to the selected saved date without discarding edits.

New scored journals use a short summary: **Session recap**, **Agreement and conflict**, **Directional consensus**, and **Concerns**. The prompt targets roughly 150–200 words including server-rendered facts; AI explanations have a combined 160-word maximum. The narrative distinguishes actual price movement, the selected rule version’s consensus, and any separate final-candle change. Detailed candle evidence, indicator values, factor outcomes and rules remain in their existing tables and disclosures rather than being repeated in the text. Short summaries use the full reading width without a section sidebar. Older saved or pending journals retain their original text; generate a new journal to use the new format. Written-strategy AI review keeps its existing grounded format.

Expand **Strategy & observations** to review the session inputs, or **View all six candles and indicators** for the market table. The table retains open/close time ranges, open and close prices, percentage changes, and five-decimal momentum values. On narrow screens the table scrolls within its panel. Older journals without snapshots keep their readable text. The reading view formats known journal headings and Markdown-style headings while displaying other content as plain text; it does not execute embedded HTML or turn journal content into links.

The scored mode calculates the official decisions deterministically. AI prose remains commentary and can still need review; it cannot replace the separate calculated-results panel. In written/AI mode, grounding binds evidence values but does not prove the AI's rule interpretation. User text edits are saved separately from the original draft and are not checked by the generation-time grounding rules.

## Four-factor strategy v8

Each factor awards up to its weight to at most one side per completed candle. All comparisons use unrounded values. The default scored preset is `four_factor_v8`. New v8 results use rule revision 1; the session summary averages all six candles equally. EMA20 vs SMA190 earns **1 directional point when its absolute gap is 60 pips or less**, including exactly 60, and **2 points when larger**; each of the other three factors is worth at most one point. The momentum factor is reduced to half a point during a qualifying slowdown.

| Factor | Weight | Bullish condition | Bearish condition |
| --- | ---: | --- | --- |
| Two closes vs EMA20 | 1 | Current and previous completed trading candles each close strictly above their own EMA20 | Both close strictly below their own EMA20 |
| EMA20 vs SMA190 | Up to 2 | EMA20 > SMA190: 1 point for a gap ≤60 pips; 2 for >60 | EMA20 < SMA190: 1 point for a gap ≤60 pips; 2 for >60 |
| RSI-based MA thresholds and trend | Up to 1 | MA ≤36 earns 1. Inside 36–64, three strictly rising readings earn 1; reduce to 0.5 when 60 ≤ MA <64 | MA ≥64 earns 1. Inside 36–64, three strictly falling readings earn 1; reduce to 0.5 when 36 < MA ≤40 |
| Momentum direction and pace | Up to 1 | Rising on either side of zero: 1 point; 0.5 if slowing | Falling on either side of zero: 1 point; 0.5 if slowing |

For EUR/USD, one pip is 0.0001, so 60 pips is an absolute price gap of 0.0060. The comparison uses the full stored indicator values, converted to decimal before subtracting to avoid binary subtraction artifacts at exactly 60. Display rounding does not decide the result. Equal EMA/SMA values earn zero; missing inputs are unavailable. The five-point maximum and alignment denominator stay fixed when EMA/SMA is reduced. The table labels the gap condition and shows its value in factor evidence; the information icon explains the saved rule. This revision applies to newly generated daily, Today and custom-range results.

From v6 onward, **every RSI threshold and trend comparison uses SMA14 of RSI14**, stored as `rsi14_sma14`. This is a simple average of fourteen consecutive Wilder RSI14 readings, not RSI computed from smoothed prices. It includes the current completed candle and uses continuous warmup history across sessions and weekends. Values stay unrounded for scoring; both raw RSI14 and its MA display to two decimals. Missing readings are not replaced or skipped: a full fourteen-reading window is required. For ordinary history, the first MA needs 28 closes. The existing 300-candle warmup remains sufficient. Smoothing responds more slowly to changes and does not guarantee better forecasts.

RSI-based MA thresholds take priority based on the **current** completed candle: ≤36 earns one bullish point and ≥64 earns one bearish point, even if the RSI-based MA trend points the other way. Strictly between those thresholds, compare the two previous completed readings with the current one: `older < previous < current` earns up to one bullish point and `older > previous > current` earns up to one bearish point. Earlier readings may be outside the 36–64 band. Equal pairs or mixed directions earn no point. Invalid/missing current RSI-based MA is unavailable; missing or nonconsecutive earlier MA makes an in-band trend unavailable but does not prevent a valid current threshold decision. This is a three-reading trend, not confirmed swing highs/lows or price divergence. The single RSI factor is capped at one point. Saved `rsi_signal.source="rsi14_sma14"` identifies the smoothed series; `rsi_signal.basis` distinguishes thresholds from rising/falling/mixed trends, and the UI and AI explanations use that basis.

In v8, threshold proximity reduces only a confirmed trend point: **60 ≤ MA <64 and rising earns 0.5 bullish points**, while **36 < MA ≤40 and falling earns 0.5 bearish points**. Both require the same three strictly consecutive MA readings. Exactly 60 and 40 qualify; exactly 64 and 36 use the full threshold point instead. Falling MA near 64 and rising MA near 36 keep their full trend points. Mixed/equal readings earn zero, and missing history stays unavailable. The reduction never awards the opposite side a point. `rsi_signal.reduced` and `rsi_signal.proximity` record why; the UI shows “near overbought” or “near oversold” and the AI receives the authoritative result. All completed candles still contribute equally, using the unchanged five-point maximum. The reduction describes proximity, not confirmed reversal, momentum slowdown, or consolidation.

Squeeze ON is already available as volatility-compression context. It is not a fifth scored factor and does not identify breakout direction.

Momentum direction follows the latest delta, independent of its sign: positive/falling is bearish and negative/rising is bullish. Unchanged momentum is neutral. A move to exactly zero still earns the directional point and resets the pace comparison. The proposed ±0.0025/near-zero factor is not included.

Momentum pace uses exactly **three consecutive completed trading candles**, producing two deltas: `previous − older` and `current − previous`. When all three values stay strictly on the same side of zero and both deltas have the same direction, a smaller latest delta magnitude reduces that direction's point to **0.5**. This applies to all four sign/direction combinations. For example, 0.00300 → 0.00200 → 0.00150 has deltas −0.00100 → −0.00050 and earns half a bearish point; −0.00300 → −0.00200 → −0.00150 earns half a bullish point. Slowing does not award an opposite-side point or establish a reversal.

Equal delta magnitudes retain the full point and display **Steady pace**; larger magnitudes display **Accelerating**. A newly qualifying directional move retains the full point if the preceding delta was zero or in the other direction. A zero touch or crossing anywhere in the three-value window displays **Zero-crossing reset** and resets the slowdown comparison; the base direction can still earn its point. Missing or nonconsecutive three-candle history makes the v3 through v8 momentum factor unavailable, with no assumed full point. Scheduled closures are allowed, including holidays and daylight saving transitions. Only current and past candles are used.

A numerical equality tolerance (`rel_tol=1e-9`, `abs_tol=1e-12`) avoids false slowdown labels caused by floating-point subtraction. This is not a market-noise filter: other decreases count, and a broader minimum-change threshold has not been introduced. The rule definition stores the lookback, reduced points, and tolerance. The result stores the original momentum values, both deltas, movement and pace labels, and awarded points. The table shows **Slowing** beside the half-point result; expanded evidence shows the deltas to five decimals. Tiny differences can therefore affect the rule while looking equal after display rounding.

The consecutive-close rule uses a rolling pair: a longer streak still earns only one point on each candle. A previous candle must directly precede the current candle, allowing for scheduled market closures. Missing or invalid predecessor context makes affected factors unavailable; no missing bars are invented.

For each candle, bullish and bearish totals are each shown out of **five possible points**, across **four factors**. Alignment is `weighted points / 5 × 100`, with neutral and unavailable factor counts shown separately. For example, with an EMA/SMA gap greater than 60 pips, bullish EMA/SMA and consecutive closes with bearish RSI and neutral momentum give 3 bullish points, 1 bearish point and 1 neutral factor: 60% bullish alignment and 20% bearish alignment. A bullish EMA/SMA condition with a gap greater than 60 pips (2), bullish consecutive closes (1), slowing bullish momentum (0.5), and neutral RSI produce 3.5/5 = 70% bullish alignment. With the same conditions but an EMA/SMA gap of 60 pips or less, the total is 2.5/5 = 50%. The four-factor coverage count is separate from the five-point maximum; reduced-point factors are reported separately from neutral or unavailable factors. Net score is bullish minus bearish. With all four factors evaluated, the larger total sets the directional lean; an equal nonzero total is mixed and zero/zero is neutral. Incomplete coverage withholds the directional label. These percentages measure rule alignment, not a calibrated likelihood of future price movement.

Every session shows all six individual candle scores. In v4 through v8, **session-average bullish points** are the sum of C1–C6 bullish points divided by six; bearish points are averaged separately. Each candle has equal weight, including reduced EMA/SMA and half-point momentum outcomes. The maximum average remains **5**, and alignment is average points divided by five, multiplied by 100. Net is the session's bullish-minus-bearish total divided by six. The larger average sets the overall lean; equal nonzero averages are mixed and zero/zero is neutral. Calculations and stored values stay unrounded; summary points, net and alignment display two decimals.

The smaller **Session-end bias** label reports **C6 only**, separately from the session average. For example, candle scores of 5/0, 5/0, 5/0, 5/0, 0/4 and 0/5 produce average bullish 3.33/5 (66.67%), average bearish 1.50/5 (30.00%), net +1.83 and a bullish session lean, while the session-end label is bearish. This preserves the late change in direction without giving the final candle extra weight. Price direction remains the observed session return.

Session coverage counts **24 factor checks** (four on each of six candles). Neutral and reduced-point outcomes are available evaluations, but any unavailable input makes the session average **Incomplete**. In that case average bullish/bearish points, net and alignment percentages are stored as null and displayed as unavailable, not zero; incomplete candles are never silently excluded from the denominator. Individual candle results remain visible, and C6 can still supply a session-end label when its own inputs are complete. The server sends both the session average and the separate session-end result to the AI, and renders their official values in the journal itself.

The v8 evaluation retains schema version 1 with `summary.method="session_average"`, session coverage metadata, and a separate `session_end` object. Existing final-candle summaries keep their original shape. The evidence disclosure shows the required current and preceding inputs; momentum, deltas and prices display five decimals. The Price change % column after Bias uses each candle’s stored open-to-close price change. Scores and raw inputs are stored with the full rule definition/version and are not recalculated when a journal is reopened.

Version 1 retains RSI 30/70 and one point per factor (four possible points). Version 2 retains RSI 40/60 and two-point EMA/SMA weighting, with full momentum points and no slowdown adjustment. Version 3 adds momentum slowdown. These three versions retain C6-only summaries. Version 4 retains its threshold-only RSI, sign-dependent momentum, session averaging and revision-2 EMA/SMA distance weighting. Older saved v4 results without a revision retain their original weights. Version 5 adds the raw-RSI trend fallback and both new momentum directions, keeping the five-point maximum and averaging behavior. Version 7 uses full thresholds of 40 and 60 and reduces rising trends from 56 to below 60 and falling trends above 40 through 44. Version 6 keeps full trend points. Version 6 changes only the RSI source to SMA14 of RSI14 for both checks. Its market snapshot uses schema version 4 and stores separate `rsi` and `rsi_ma` settings; scoring still uses evaluation schema version 1.

Existing profiles, saved journals and pending drafts are never automatically upgraded or recalculated. The selector offers v8 and Written strategy; older profiles remain readable and must explicitly switch to a current method before reuse in the UI. Existing clients can still request older daily rules. Today and custom ranges default to v8. Calendar and entry-card averages accept saved v4–v8 results. The renderer, factor badges and help use each journal's stored version, outcomes and definitions.

## Data storage

SQLite data lives at `backend/data/journal.db`. It contains saved daily and custom-range journals, staged generated drafts, and strategy profiles. Custom ranges use the separate `range_journals` and `range_generated_drafts` tables, created automatically on backend startup. Daily and custom IDs can overlap because they refer to different tables and API routes. Existing daily entries, profiles, and pending drafts remain intact. The database is local to this checkout and is ignored by Git; committing or pushing code does not back up your journals. To make a simple file backup, stop the backend and copy the database to a separate location.

**Journal names:** After generation, enter an optional name (up to 120 characters) above the journal evidence, then save. To rename a saved daily, Today or custom-range journal, open it, edit **Journal name**, and choose **Save changes**. Clearing the name restores the journal-number label in saved lists. Names may repeat; IDs and dates still identify entries. Names are plain-text metadata, stored in a separate `title` column and never sent to the AI. Renaming preserves original drafts, evidence, scores and creation dates; it does not reorder the calendar source. Name edits use the same unsaved-change protections as text edits. Existing journals receive an empty name automatically on backend startup, and old pending drafts can still be saved.

Drafts do not appear in **Saved journals** until you click **Save journal**. Unsaved editor changes are held in the browser and can be lost on refresh. Older journals created before market snapshots were added remain readable but have no stored candle evidence.

Backend startup adds nullable score columns to saved journals and staged drafts, and a nullable rule-set identifier to strategy profiles. Existing journals and pending drafts remain readable, with no invented historical scores. Profile changes, deletion, and journal-text edits do not change an already saved rule evaluation.

The calendar groups entries by **journal session date**, not the date you saved them. Its percentage is `(session close - session open) / session open * 100`, using the stored EUR/USD H4 snapshot for the 5 p.m.–5 p.m. New York window. This is market price change, not trade profit or loss. If multiple journals share a date, the day uses the most recently saved usable snapshot; their percentages are never added together. Flat sessions and entries without usable snapshots stay neutral. Dates without saved journals have no percentage, and viewing the calendar makes no OANDA or OpenAI requests.

Each marked date also shows **Avg net** below the percentage: the saved session-average bullish points minus saved session-average bearish points, displayed to two decimals with a sign. The score comes from the **same journal as the percentage**; multiple journals are never averaged together, and a newer written-AI entry does not borrow an older entry’s score. Positive/negative day colors still represent market price change. Zero displays as `0.00`; `—` means no complete session-average score. Written-AI reviews, older final-candle methods, incomplete averages and partial Today snapshots do not supply a daily average. A fully completed Today snapshot can supply it. Older v4 averages remain valid with their recorded rule revision; viewing the calendar never recalculates them. Deleting the source entry selects the next usable snapshot for both fields. The **Selected Date** header repeats that same average and names its source journal. Each entry card also shows its own stored average net score, so entries for the same date can differ. Partial Today entries label their completed-candle average **so far**; they do not supply a full-day calendar average. Missing or incomplete calculated averages stay unavailable rather than becoming zero.

**Range** below **Avg net** shows the difference between the session high and low in EUR/USD pips, to one decimal place. It uses the same saved snapshot as the percentage. A flat range reads `0.0`. Missing or incomplete data shows `—`.

Use the month arrows or **Jump to month** to browse, **Today** to return to the current New York date, and **Latest saved date** to find your most recent journal session. Select a date to see all its entries, with pagination when there are more than 20. The calendar shows every saved date in the month, regardless of that list's page. Calendar days support arrow keys plus Home/End. **Refresh calendar** reloads the displayed month and date after changes in another browser tab or a failed request.

Use **Delete** beside an entry in Saved journals, or **Delete journal** in an open saved entry. The confirmation identifies the journal and warns that deletion cannot be undone. Deletion removes that journal's original draft, saved edits, and market snapshot. If it is open, its editor closes after deletion; other open drafts and strategy profiles are preserved. The calendar and entry list refresh while keeping the selected month and date. If deletion empties the current page, the list moves to the last remaining page. A failed request displays an error, and an entry already deleted in another tab is removed from the stale view when you confirm deletion.

Use **Delete** beside a strategy profile, or **Delete profile** in its editor. The confirmation names the saved profile and warns about unsaved edits if that profile is open. Deletion clears that profile's editor; edits to another profile are kept. Existing journals, staged drafts, and strategy text already copied into the generation form retain their rules. The deleted profile's name is removed from the form's loaded-profile label, and that name can be reused for a new profile. Failed deletion keeps the profile and editor available for retry; confirming deletion of an already deleted profile removes it from the stale view.

## Automated checks

From the repository root, run the backend tests:

```bash
cd backend
./.venv/bin/python -B -m unittest discover -s tests -t . -v
```

All automated backend tests live in `backend/tests/`. Run discovery from `backend` so the application modules and shared test helpers can be imported. To run one file, use its package name, for example:

```bash
./.venv/bin/python -B -m unittest -v tests.test_journal_calendar
```

Selected backend test coverage:

| File | Tests | Coverage |
| --- | ---: | --- |
| `tests/test_review_market_context.py` | 5 | Swing confirmation, ATR, complete daily and weekly periods, DST, gaps and cutoff protection |
| `tests/test_structure.py` | 7 | Prior swing direction, one-close breaks, repeated crossings, persistence, range baseline and cutoff protection |
| `tests/test_official_releases.py` | 7 | Release parsing, BLS fallback, cached observations, revisions and AI citation checks |
| `tests/test_independent_review.py` | 6 | Saved facts, conflicts, calendar boundaries, optional conditions and unscored interpretation |
| `tests/test_overall_assessment.py` | 6 | Directional evidence, structure details, conflicting timeframes, news and calendar limits, and invalid citations |
| `tests/test_evidence_classification.py` | 3 | Fact coverage, separate direction and purpose, older zone events and timing limits |
| `tests/test_assessment_weighting.py` | 8 | Window boundaries, direction, coverage, zone caps, freshness, thresholds, cutoff and model authority |
| `tests/test_overrides.py` | 10 | Conditional rules, critical zones, timing, non-stacking limits and advisory evidence |
| `tests/test_forming_review.py` | 6 | Live support and resistance tests, provisional indicators, frozen previews, exclusions and citations |
| `tests/test_market_hours.py` | 7 | Verified FX closures, reopening, custom ranges, setup and Today cutoffs, weekly context, charts and retests |
| `tests/test_market_data.py` | 14 | Session boundaries, candle validation, history cutoff, and provider errors |
| `tests/test_journal_evidence.py` | 13 | Saving, immutable original evidence, repeated saves, and older database migration |
| `tests/test_journal_grounding.py` | 19 | Candle references, rendered values/times, structured output, rejected drafts, and the Sol/medium request sent by the SDK |
| `tests/test_journal_deletion.py` | 9 | Deletion, stale requests, isolation, persistence, rollback, pagination, and browser access |
| `tests/test_journal_names.py` | 9 | Daily/range/Today naming, title validation and retries, migrations, unchanged evidence, duplicate names, isolated IDs, and per-entry full/provisional/zero/missing scores |
| `tests/test_journal_calendar.py` | 16 | Monthly counts, date filtering, leap days, saved percentages and average net scores, same-entry selection, zero/missing/invalid scores, historical revisions, partial sessions, pagination and deletion fallback |
| `tests/test_strategy_profiles.py` | 10 | Profile creation, updates, validation, persistence, and journal independence |
| `tests/test_strategy_profile_deletion.py` | 9 | Profile deletion, copied-rule preservation, stale edits, name reuse, rollback, persistence, concurrency, and browser access |
| `tests/test_strategy_rules.py` | 16 | Versioned weights and RSI boundaries, exact comparisons, momentum sign/change, rolling pairs, predecessor context, weekend/DST continuity, missing data, final-candle bias and no future influence |
| `tests/test_scored_journal.py` | 15 | Version upgrades, weighted rendering, canonical presets, AI result boundaries, immutable scores, profile mode changes, migrations, saved/reopened results and concise score rendering |
| `tests/test_momentum_slowdown.py` | 14 | Three-candle deltas, half-points, mirrored bearish behavior, numeric equality, zero-crossing resets, missing history, weekend/DST continuity, old versions and no future influence |
| `tests/test_journal_summary.py` | 8 | Short output, canonical market facts, mismatched directions/method rejection, incomplete averages, word limit, mixed/neutral results and old-text preservation |
| `tests/test_session_average.py` | 14 | Equal averaging, late reversals, half points, missing data, mixed/neutral sessions, legacy methods, canonical AI inputs, profile upgrades and immutable saving |
| `tests/test_custom_range.py` | 23 | Inclusive dates and limits, full-session coverage, continuous indicators, weekends/DST, equal range averaging, global candle references, AI validation, immutable saving, daily/custom isolation, deletion, pagination and startup preservation |
| `tests/test_rsi_ma.py` | 6 | Smoothing precision, warmup, missing readings, causal calculations and daily/Today/range consistency |
| `tests/test_hosted.py` | 4 | Hosted login for the UI and API, health checks, cross-origin write protection, persistence and required deployment settings |
| `tests/test_strategy_v8.py` | 2 | Widened RSI MA boundaries, reduced trend points, and v7 compatibility |
| `tests/test_strategy_v7.py` | 14 | Near-threshold boundaries, strict trend checks, half-point totals across daily/Today/range, AI metadata, calendar scores and saved v6 preservation |
| `tests/test_strategy_v6.py` | 11 | MA versus raw RSI conflicts, thresholds, trends, missing settings/history, version compatibility, AI evidence and saved/calendar results |
| `tests/test_strategy_v5.py` | 17 | RSI threshold priority, strict trends, missing history, all momentum quadrants and slowdown, no future influence, range continuity, AI inputs, saved v4/v5 compatibility and calendar scores |
| `tests/test_ema_distance.py` | 11 | Inclusive 60-pip boundaries in both directions, full precision, missing inputs, fixed denominator, combined reductions, daily/range/Today reuse, AI inputs and immutable historical v4 revisions |
| `tests/test_today.py` | 23 | Empty/partial/full sessions, close boundaries, rollover, weekend/DST history, future-data exclusion, delayed candles, partial grounding and averages, cache expiry, AI snapshot consistency, immutable saving, cutoff-safe event schedules and calendar semantics |

These tests use dummy credentials, simulated provider responses, and temporary databases. They do not make live OANDA/OpenAI requests or change your saved journals. No running backend server or real `.env` is required. Some tests intentionally log an evidence-rejection message; a successful run ends with the total test count and `OK`.

From the repository root, check the frontend:

```bash
cd frontend
node --test tests/*.test.js
npm run lint
npm run build
```

The frontend tests cover date placement, leap years, month/year navigation, New York date boundaries, percentage and signed average-net formatting, version-aware RSI/momentum badges, range validation and preview mapping, Today snapshot consistency/freshness and summary changes, current strategy choices and retired-profile handling, journal-name fallbacks and unsaved-name detection, and preservation of daily/range/intraday journal text. The build writes generated frontend assets to `frontend/dist`. It does not start the backend or publish the app.

The separate `backend/check_oanda.py` and `backend/check_openai.py` scripts are optional **live connection checks**, not part of the automated suite. They use real credentials and contact the providers; the OpenAI check uses API tokens. The OpenAI check uses the configured model with medium reasoning and a smaller 2,048-token limit. It prints the requested and returned model, response status, and usage, and exits with an error for incomplete or empty replies. The OANDA check currently uses the fixed session date 2026-10-20.

## Troubleshooting and limits

- **Cannot connect / Failed to fetch:** confirm the backend is running on port 8000 and open the frontend on port 5173.
- **Session not finished or incomplete:** choose a completed weekday session. Generation needs all six completed candles and enough earlier history.
- **Want an intraday review:** open Today. It scores the completed portion of the active session; daily and custom-range forms still require complete sessions.
- **Today refresh failed or is outdated:** check the backend and retry. An overdue candle may be delayed or absent due to an early market close. A generation snapshot can also expire after 30 minutes or a backend restart; refresh the page's data before generating again.
- **Custom range rejected** — Include a trading session within 31 calendar days and wait for the selected end date’s 5 p.m. New York cutoff. Check for unexpected gaps in included sessions.
- **OANDA access error:** check the practice account credentials and required practice API URL in `backend/.env`.
- **AI request failed:** check API access, the configured model, and the error shown by the app. Failed generation does not create a saved journal.
- **AI draft failed its evidence checks:** the generated response failed validation. No new draft was staged; you can try generating again.

This version supports local use on one computer, without user accounts or authentication. It reviews completed sessions and the completed candles within an ongoing session; it does not place orders, provide live entry signals, or run strategy backtests. Historical availability depends on the provider, and the automated tests do not establish that live provider access is working.
