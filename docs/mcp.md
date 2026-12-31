# Ask your assistant

Maison speaks [MCP](https://modelcontextprotocol.io), the common language of AI assistants. Connect yours, then ask:
"add milk to the list", "who has the car tonight?", "what is left to do before the guests arrive?".

**What your assistant reads leaves your house.** It goes to the company that runs the assistant, unless yours runs at
home. Connect it only if everyone living there is fine with that.

## Connect it

1. In the app: **Profile → API tokens** (*Profil → Jetons d'API*), create one named after your assistant, and copy it.
2. Give your assistant the address of your house followed by `/api/mcp`, and the token.

With Claude Code:

```bash
claude mcp add --transport http maison https://maison.example.com/api/mcp --header "Authorization: Bearer $HUB_TOKEN"
```

With an assistant set up by a file:

```json
{
  "mcpServers": {
    "maison": {
      "type": "http",
      "url": "https://maison.example.com/api/mcp",
      "headers": { "Authorization": "Bearer hub_…" }
    }
  }
}
```

Assistants that only accept a "Sign in" button (OAuth), such as the custom connectors of the Claude and ChatGPT
websites, cannot connect yet.

## What it can do

| Section | Read | Change |
| --- | --- | --- |
| The house today | `house_today`, `list_people` | |
| Shopping | `list_shopping` | `add_shopping_item`, `check_shopping_item` |
| Chores | `list_chores` | `add_chore`, `complete_chore` |
| Agenda | `list_events` | `add_event` |
| Cars | `list_cars`, `list_car_reasons` | `reserve_car` |
| Cupboards | `list_inventory` | `adjust_stock` |
| Notes and rules | `list_notes`, `list_rules` | `add_note` |
| Things to fix | `list_issues` | `report_issue` |
| Conversation | `read_chat` | `send_message` |

## What it cannot do

- Go further than you: it acts in your name, with your rights. A section closed to you is closed to it.
- Read the codes, touch accounts, settings or notifications, or delete anything.
- Go on after you revoke the token: **Profile → API tokens**. A token that is not used for 90 days is erased.

A message or a note can contain text written to trick an assistant. Keep the confirmation of your assistant turned on for
the tools that change something.

## Add a tool

A tool is one entry in `TOOLS`, in `backend/src/mcp/tools.rs`: a name, a sentence for the assistant, a route of the
[API](api.md) and its inputs. Rights, checks and notifications come from the route. The tests go through every entry.

The server is stateless and answers in plain JSON. It speaks the 2026-07-28 version of the protocol, and the ones with a
handshake back to 2025-03-26.
