# Session workflows

## Choose between dispatch, resume, and subagents

Decide this before every send. `dispatch` always creates a new top-level session; `resume` continues an existing one, and `resume --steer` is the form that corrects a session while it is still running.

| Situation | Use | Why |
| --- | --- | --- |
| A new independent task, or a different topic | `dispatch` | A fresh session starts with a clean context and no stale assumptions. |
| An independent review of what another session just implemented | `dispatch` | The implementing session tends to confirm its own work; a fresh session avoids confirmation bias. |
| The old session is idle or stopped, and has drifted from the task or its context has grown heavy | `dispatch` | More steering of a loaded context degrades results; restart with a concise brief instead. If it is still running, prefer `--steer` first, or `stop` it and confirm it is idle before dispatching a replacement. |
| The same task continues and the earlier context still helps: a re-review after fixes, a follow-up question, the next step | `resume` on the idle session | The session already holds the task, the candidate version and the findings; rebuilding them costs more than it saves. |
| A running session needs a correction | `resume SESSION --steer` | Steer the running root session in place instead of starting a parallel duplicate. |
| The original session was interrupted or its context was compacted | `status`, then `resume` on the original ID | Apply Recover the original session below. Never `dispatch` again for the same task. |

WhalePort has no protocol switch that controls DSH subagents; whether DSH starts them is decided by the prompt. Scope them in the task text. Forbid subagents for a small change, a task with concurrent file-write risk, or when you already run several DSH sessions in parallel, so nested parallelism and write conflicts stay out of the task:

```text
Do not start subagents. Do this task yourself in this session, and do not modify files that other sessions may be writing.
```

Allow them for large read-only research or independent multi-module analysis, where parallel readers do not compete for the same files:

```text
You may use subagents only for read-only research or independent analysis of separate modules. Keep every file change in this session; subagents must not write files.
```

## Delegate an independent review

Confirm the workspace root, model, effort, permitted actions, expected output, and who approves. Dispatch from the caller’s current workspace; when dispatch is rejected with candidate workspaces, pick the matching one by `workspaceId` and retry with `--workspace-id` instead of falling back to a shared parent workspace. Keep any read-only restrictions in the task itself. Start a new top-level session once.

```sh
whaleport dispatch --cwd "$PWD" --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title "Project review" <<'TASK'
Review the current candidate without editing files.
Give evidence for each finding and identify the version reviewed.
TASK
```

For a synchronous review, add `--wait --timeout-ms 60000` to the same command before the heredoc. For a multi-hour run, use `--wait --timeout-ms 21600000` (6 hours, at most 24 hours) or `--wait --until-done`. Do not run both variants for one task.

Record the returned session ID, `profile`, actual selection, task, candidate version, `interactionMode` and `autoHandoff`. If the user asked only for dispatch, report the receipt. When the user needs a final result, wait through completion and check the reply.

## Decide who waits and who approves

| User request | Mode | Waiting |
| --- | --- | --- |
| The result is needed to continue | `whaleport` | Keep waiting, apply the decision rules, keep auto-handoff on unless told otherwise. |
| Deliver only, the user will check later | `desktop` | Do not wait. Tell the user approvals land in the DSH interface for this instance. |
| The user names an approval owner | Follow it | Wait only when the user wants follow-up. |
| Only the main agent may handle interactions | `whaleport --no-auto-handoff` | Keep waiting. |
| Overnight multi-hour run without listening | `desktop` when no follow-up is required | Settle foreseeable permissions (within the caller session's own permission) and decisions before sending; check with `status` / `result` later. |

## Continue a review after fixes

Read the previous result and verify that the target session is idle. Send one new instruction only after the candidate has changed or the user requests further work.

```sh
whaleport result SESSION
whaleport resume SESSION --permission read-only --interaction-mode whaleport --prompt 'Review the entire updated candidate independently.' --wait
```

## Work in parallel

Use one dispatch per independent task. Track each task's ID and `profile` separately, for example a test review and a documentation review. Keep overlapping writes out of parallel assignments. Wait on each ID, report failures independently, and match each reply to the correct candidate before combining results.

## Recover the original session

Use this after the client restarts or the context is compacted. Do not create a new session for the same task.

1. Use the saved receipt: call `whaleport status SESSION --profile PROFILE` with the saved `profile` and `sessionId`. Never `dispatch` or `resume` again just to find the task.
2. Only when the receipt is lost, incomplete, or several tasks run, call `whaleport sessions --cwd DIR --query TEXT --limit N` and match by workspace, title and `updatedAt`. If two candidates look alike, ask the user instead of guessing.
3. Read the snapshot: `running` means keep going; `input-required` means inspect `pendingDetails`; `failed` with `error` or `runtimeErrors` means apply the error rule in SKILL.md; `completed` means read `reply` with `result`.
4. Distinguish the two intents:
   - **Take a look**: only `status` / `result`. Do not `wait`, do not `configure`, and do not change who owns a pending approval.
   - **Keep following up**: `configure SESSION --interaction-mode whaleport` when the route was lost, then `wait`. Call `resume` only when the session is idle or failed and the user asks to continue.
5. If `status` shows an approval that must stay with you while you ask the user, run `whaleport wait SESSION` once to claim it before asking, or it hands off to the DSH interface after 60 seconds.

## Recover after a timeout or interruption

1. With a known ID, check `whaleport status SESSION`. If no receipt arrived, inspect the selected DSH instance or `sessions` to determine whether the prompt was accepted.
2. If work continues, call `whaleport wait SESSION --timeout-ms 60000` (or `--until-done` for long runs). Do not poll in a tight loop.
3. On `input-required`, apply the decision rules in SKILL.md. Resume `wait` on the original ID after settlement. If a quota stopped work, preserve the session and report the interruption. A wait cannot restart a failed turn.
4. On a non-empty `runtimeErrors`, apply the error rule and the retry-period action table in commands.md. A lost connection says nothing about the DSH task: check `status` before sending anything.
5. When settled, inspect the reply or failure reason. Only send a new instruction when authorized.

## Correct or stop a running session

Change the route or preset without a new prompt when the user asks for it mid-run.

```sh
whaleport configure SESSION --permission workspace-write
whaleport configure SESSION --interaction-mode desktop
whaleport configure SESSION --model zai-coding-cn/glm-5.4 --effort high
whaleport stop SESSION
whaleport stop SESSION --agent CHILD_ID
whaleport resume SESSION --steer --prompt 'Redirect after stopping that subagent.'
```

`configure` never approves a pending request; re-read `pendingDetails` after it. Change `--model` or `--effort` only on the user's explicit decision; the returned `selection` is the choice recorded for the session and takes effect on the next step (or the next `resume` when idle) without interrupting the current request or a same-step retry. `stop` returns `accepted: true` (with optional `stoppedChildren`) or `alreadyIdle: true` plus the latest snapshot; report subagents or workflows that are still converging or running instead of claiming everything stopped. When `progress` shows one subagent drifting while siblings remain on track, run `whaleport stop SESSION --agent CHILD_ID` to stop only that child, then `whaleport resume SESSION --steer --prompt ...` to redirect the root session without wasting sibling work.

## Watch progress

While a long task runs, read `whaleport progress SESSION` when the user asks what is happening or you suspect drift. The latest steps, `cursor` and `lastActivityAt` show where the turn stopped; `activeSubagents` lists running children and children waiting for input. Drill into one with `whaleport progress SESSION --agent CHILD_ID`, and pass the last `cursor` as `--since-cursor` to read only new steps. The call never claims or cancels a pending interaction, and `truncated: true` means the window was clipped. Decide corrections with `configure` or `stop`; never re-send the task to inspect it.

## Take over a handed-off approval

Use this only when the user explicitly asks you to take over an approval that already moved to the DSH interface (`source: "desktop"`, `answerableRemotely: false`). Never do it on your own: `stop` + `resume` aborts the current turn and needs confirmation.

1. Run `whaleport status SESSION`. If a pending item belongs to a subagent (`isSubagent: true`), `activeChildren` or `activeSubagents` is non-empty, `occupiedSlots > 0` (for example, an external subagent or one starting/stopping), or a workflow still runs, do not run `stop` + `resume`. Explain why: `stop` interrupts active subagents asynchronously and does not stop workflows or subagents still starting (it may return `accepted: true`), and aborting them plus a forced rerun could lose progress, desynchronize, or duplicate the children's work. Ask the user to handle it in the DSH interface for this instance, then `wait` again.
2. For a pure root pending item with nothing else active, explain the cost: `stop` aborts the whole current turn, not just the approval, and the rerun may repeat steps and spend extra context. Obtain an explicit confirmation, or rely on the user's explicit request to rerun and take over.
3. Run `whaleport stop SESSION`. Read the returned snapshot: the original approval must be gone (`pendingDetails` empty) and the session must be idle rather than already running a new turn from a kept queued message. If work already continues, do not add a second `resume`; `wait` instead.
4. Once idle, run `whaleport resume SESSION --interaction-mode whaleport --no-auto-handoff --prompt 'Continue the interrupted task.' --wait` (omit `--no-auto-handoff` unless the user wants no further handoff). The explicit interaction mode is required because an omitted one keeps the in-memory route, which may be lost.
5. On `input-required`, handle the new approval with the decision rules in SKILL.md and keep waiting.

Prevention: when the user wants every approval handled by you, dispatch with `--interaction-mode whaleport --no-auto-handoff`. `--wait` and `--until-done` stop waiting on timeouts, approvals and client interruptions, so they cannot guarantee no handoff on their own.

## Delegate from DSH itself

From the original DSH session, confirm shell access, permission to read the private connection file, and loopback access. Use `dispatch` to create an independent top-level conversation. Keep its ID distinct from the caller's and avoid delegating the same task recursively. The original conversation can continue while the new one runs.

## Coordinate pending work

Track each root ID, `profile`, `permission`, `title`, `client` (when required), `interactionMode` and `autoHandoff` alongside the assignment. Confirm `permissions` and the caller session's own permission boundary before continuing. Assign one responder per item across clients. Read `pendingDetails` again after every `respond` or `configure`. For a child, keep the root as the response target and use the child's details for context.

A proposed change from review to implementation needs user approval. Block an actual unauthorized write. Leave any open scope question pending while you ask. A reply cannot raise permissions. After the turn settles, use `resume` on the idle session or `configure` while it runs with a new preset within the caller session's own permission. A handoff transfers just one request; `configure --interaction-mode desktop` transfers all of them once.
