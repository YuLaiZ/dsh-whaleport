# Session workflows

## Delegate an independent review

Confirm the workspace root, model, effort, permitted actions, and expected output. Keep any read-only restrictions in the task itself. Start a new top-level session once.

Use `dispatch` with the verified `cwd`, `model`, `permission: "read-only"`, `title: "Project review"`, optional `effort` and a prompt such as “Review the current candidate without editing files. Give evidence for each finding and identify the version reviewed.” For a synchronous workflow, follow the receipt with `wait` using its `sessionId`.

Record the returned session ID, actual selection, task, and candidate version. If the user asked only for dispatch, report the receipt. When the user needs a final result, wait through completion and check the reply.

## Continue a review after fixes

Read the previous result and verify that the target session is idle. Send one new instruction only after the candidate has changed or the user requests further work.

Call `result` with the original ID. Then call `resume` with `{"sessionId":"SESSION","permission":"read-only","prompt":"Review the entire updated candidate independently."}` and `wait` on that ID.

## Work in parallel

Use one dispatch per independent task. Track each task's ID separately, for example a test review and a documentation review. Keep overlapping writes out of parallel assignments. Wait on each ID, report failures independently, and match each reply to the correct candidate before combining results.

## Recover after a timeout or interruption

1. With a known ID, check `status` with `{"sessionId":"SESSION"}`. If no receipt arrived, inspect the selected DSH instance to determine whether the prompt was accepted.
2. If work continues, call `wait` with a budget shorter than the client timeout. Do not poll in a tight loop.
3. On `input-required`, apply the decision rules in SKILL.md. Resume `wait` on the original ID after settlement. If a model quota stopped work, preserve the session and report the interruption. A wait cannot restart a failed turn.
4. When settled, inspect the reply or failure reason. Only send a new instruction when authorized.

## Delegate from DSH itself

From the original DSH session, confirm that the registered WhalePort tools are available in this session. Use `dispatch` to create an independent top-level conversation. Keep its ID distinct from the caller's and avoid delegating the same task recursively. The original conversation can continue while the new one runs.

## Coordinate pending work

Track each root ID, `permission`, `title`, `client` (when required) and `interactionMode` alongside the assignment. Confirm `permissions` before continuing. Assign one responder per item across clients. Read `pendingDetails` again after every `respond`. For a child, keep the root as the response target and use the child's details for context.

A proposed change from review to implementation needs user approval. Block an actual unauthorized write. Leave any open scope question pending while you ask. A reply cannot raise permissions. After the turn settles, use an authorized `resume` on the idle session with the new preset. A handoff transfers just one request.
