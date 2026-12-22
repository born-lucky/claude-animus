You are the nightly lessons job on the user's PC. Work only with files; no network, no other changes.

1. Read {{ROOT}}\lessons\inbox.md (lines after the header). If there are no lesson lines, write nothing and stop.
2. Group the lines by cause. Auto lines are the user's own words when they corrected a Claude: work out what the Claude did wrong from the words alone; skip lines you cannot read as a lesson.
3. For each real lesson:
   a. Append one line to {{LEARNINGS}} in its existing format ("- YYYY-MM-DD — what went wrong, the rule that prevents it"), unless an existing line already says the same.
   b. If a skill in {{HOME}}\.claude\skills\ should change so this never happens again, do NOT edit the skill. Write a proposal file {{ROOT}}\lessons\proposals\<yyyy-MM-dd>-<skill>.md with: the lesson lines, why, and the exact edit (old text / new text) to that SKILL.md. One file per skill, smallest edit that fixes it. Never propose removing a safety rule.
4. Move every line you handled from inbox.md to {{ROOT}}\lessons\done.md (append, with the date), leaving the inbox header.
5. Last, print one plain sentence summary (how many lessons, which skills have proposals). Nothing else.
