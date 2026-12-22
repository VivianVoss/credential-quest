# Reviewing the questions

The monthly check files one issue, "Freshness check: questions to review". It names a few questions to check first and four exams to read in full. Exams whose skills outline changed come first, then the ones that haven't been reviewed for longest. That covers every exam about once a year.

Reading all questions would take about a million tokens. One exam takes about 20,000, plus the lookups. These steps keep it low.

## Steps

Start a new session for the review and work from `scripts/freshness-check/`.

1. **Check the listed questions.** Look up only what the issue names.
2. **Read one exam at a time** with `node questions.mjs packet AI-900`. Don't open `data.js`, which holds every exam. The correct answer is marked `*`, and the explanation follows `=`.
3. **Note only what looks doubtful:** retired or renamed products, limits, prices, defaults, preview status, steps in a portal, code, and questions where two answers could be right. Skip stable concepts.
4. **Check the doubtful ones on Microsoft Learn**, or GitHub Docs for GH exams. Search by topic, so one page settles several questions. Never correct a question from memory. If no source settles it, leave the question and say so in the pull request.
5. **Correct the question in place in `data.js`.** Don't add, remove or reorder existing questions, because saved progress uses their position. Keep the correct answer in the same position. New questions go at the end.
6. **If a fact could affect other exams, add it to `retired-terms.json`.** The next command then finds it in every exam. `pattern` is a regular expression, and `ignore` lists questions that are already right, such as `"AI-103 #140"`.
7. **Search all exams again** with `node questions.mjs plan`.
8. **Record the review** with `node questions.mjs reviewed AI-900`. Only do this for exams you read in full. It also marks the listed Azure retirements as handled, so finish step 1 first.
9. Run `node --test` and `node ../quality/check-answer-length.mjs`, then open a pull request that closes the issue. Merging deploys the site.

A retirement that's still years away doesn't make a question wrong. Change it only if the question recommends the product for something new.

## What this doesn't catch

A small change, such as a new limit, only shows up when its exam is read in full. If you're about to take an exam, review that one first.
