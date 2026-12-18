# Session workflows

## Delegate an independent review

Confirm the workspace root, model, effort, permitted actions, and expected output. Keep any read-only restrictions in the task itself. Start a new top-level session once.

```sh
whaleport dispatch --cwd "$PWD" --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title "Project review" <<'TASK'
Review the current candidate without editing files.
Give evidence for each finding and identify the version reviewed.
TASK
```

For a synchronous review, add `--wait --timeout-ms 120000` to the same command before the heredoc. Do not run both variants for one task.

Record the returned session ID, actual selection, task, and candidate version. If the user asked only for dispatch, report the receipt. When the user needs a final result, wait through completion and check the reply.

## Continue a review after fixes

Read the previous result and verify that the target session is idle. Send one new instruction only after the candidate has changed or the user requests further work.

```sh
whaleport result SESSION
whaleport resume SESSION --permission read-only --prompt 'Review the entire updated candidate independently.' --wait
```

## Work in parallel

Use one dispatch per independent task. Track each task's ID separately, for example a test review and a documentation review. Keep overlapping writes out of parallel assignments. Wait on each ID, report failures independently, and match each reply to the correct candidate before combining results.

## Recover after a timeout or interruption

1. With a known ID, check `whaleport status SESSION`. If no receipt arrived, inspect the selected DSH instance to determine whether the prompt was accepted.
2. If work continues, call `whaleport wait SESSION --timeout-ms 60000`. Do not poll in a tight loop.
3. On `input-required`, apply the decision rules in SKILL.md. Resume `wait` on the original ID after settlement. If a model quota stopped work, preserve the session and report the interruption. A wait cannot restart a failed turn.
4. When settled, inspect the reply or failure reason. Only send a new instruction when authorized.

## Delegate from DSH itself

From the original DSH session, confirm shell access, permission to read the private connection file, and loopback access. Use `dispatch` to create an independent top-level conversation. Keep its ID distinct from the caller's and avoid delegating the same task recursively. The original conversation can continue while the new one runs.

## Coordinate pending work

Track each root ID, `permission`, `title`, `client` (when required) and `interactionMode` alongside the assignment. Confirm `permissions` before continuing. Assign one responder per item across clients. Read `pendingDetails` again after every `respond`. For a child, keep the root as the response target and use the child's details for context.

A proposed change from review to implementation needs user approval. Block an actual unauthorized write. Leave any open scope question pending while you ask. A reply cannot raise permissions. After the turn settles, use an authorized `resume` on the idle session with the new preset. A handoff transfers just one request.
