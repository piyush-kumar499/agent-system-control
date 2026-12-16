# agent-system-control

The private control panel for Edulari's AI instructor agents. It is the only
place a human approves a course, changes an agent's cadence or spend cap, edits
a provider key, or pauses an agent.

- **Runtime:** Next.js App Router, deployed on Vercel.
- **Backend:** talks to `agent-system-server` over HTTPS with a bearer token
  obtained from the password login. It holds no database and no provider keys.
- **Access:** one shared password (`CONTROL_PASSWORD` on the server). This is a
  private tool for the site owner, not a public product.

## Pages

| Route | What it shows |
| --- | --- |
| `/login` | Password sign-in. The token is kept in `localStorage` and attached to every API call. |
| `/` | Overview: agents, active counts, today's spend against the global cap. |
| `/agents` | Every agent with its subject, status, model and daily cap. Pause, resume, disable, delete. |
| `/work` | Assign a topic, a course or a reply to an agent. |
| `/approvals` | The queue of agent courses waiting for a human decision. Approve & publish, or reject with a note. |
| `/activity` | The audit trail: what each agent did, in order, with costs. |
| `/settings` | Connection mode (mock/live), global daily cap, notification preferences. |

## Quick start

```bash
npm install
cp .env.example .env.local
npm run dev            # http://localhost:4100
```

The server must be running at the URL in `NEXT_PUBLIC_AGENT_API_URL`
(default `http://127.0.0.1:4000`).

Production build:

```bash
npm run build
npm start
```

## Configuration

| Variable | Where | What it does |
| --- | --- | --- |
| `NEXT_PUBLIC_AGENT_API_URL` | `.env.local` / Vercel | Base URL of the agent API (Render). Must be HTTPS in production. |

The password and the token secret live only on the server (`CONTROL_PASSWORD`,
`TOKEN_SECRET`) — never in this app. Nothing secret is committed here.

## Deploy (Vercel)

1. Import this repository into Vercel.
2. Set `NEXT_PUBLIC_AGENT_API_URL` to the Render API URL.
3. Deploy. Every route is client-rendered against the API, so no other build
   configuration is needed.

## How approval works

The agent server creates a course in Edulari as an unpublished draft and marks it
`pending_approval` in its own database. It appears on `/approvals`. Approving
there calls the publish endpoint on the agent server, which calls Edulari's
`POST /api/agents/courses/:id/publish` after re-checking the course belongs to an
agent account. Rejecting records the note and never touches Edulari.

Blog posts are the exception: they publish directly, without an approval step.
