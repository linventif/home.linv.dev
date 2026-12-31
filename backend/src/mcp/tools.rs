use serde_json::{Map, Value, json};

use crate::routes::{calendar, issues, shopping};

pub enum Kind {
    Text,
    Id,
    When,
    Day,
    Time,
    Whole,
    Amount,
    YesNo,
    OneOf(&'static [&'static str]),
}

pub struct Input {
    pub name: &'static str,
    pub kind: Kind,
    pub required: bool,
    pub about: &'static str,
}

pub struct Tool {
    pub name: &'static str,
    pub title: &'static str,
    pub about: &'static str,
    pub method: &'static str,
    pub path: &'static str,
    pub inputs: &'static [Input],
}

const fn must(name: &'static str, kind: Kind, about: &'static str) -> Input {
    Input { name, kind, required: true, about }
}

const fn may(name: &'static str, kind: Kind, about: &'static str) -> Input {
    Input { name, kind, required: false, about }
}

const fn read(name: &'static str, title: &'static str, about: &'static str, path: &'static str, inputs: &'static [Input]) -> Tool {
    Tool { name, title, about, method: "GET", path, inputs }
}

const fn add(name: &'static str, title: &'static str, about: &'static str, path: &'static str, inputs: &'static [Input]) -> Tool {
    Tool { name, title, about, method: "POST", path, inputs }
}

const fn change(name: &'static str, title: &'static str, about: &'static str, path: &'static str, inputs: &'static [Input]) -> Tool {
    Tool { name, title, about, method: "PATCH", path, inputs }
}

pub const TOOLS: &[Tool] = &[
    read(
        "house_today",
        "The house today",
        "What is going on right now: cars, events of today and tomorrow, open issues, shopping, food about to expire, unread messages.",
        "/dashboard",
        &[],
    ),
    read("list_people", "People", "Who belongs to the house, with their ids.", "/users", &[]),
    read("list_shopping", "Shopping list", "Everything on the shopping list, bought or not.", "/shopping", &[]),
    add(
        "add_shopping_item",
        "Add to the shopping list",
        "Adds one item to the shopping list.",
        "/shopping",
        &[
            must("name", Kind::Text, "What to buy."),
            may("quantity", Kind::Text, "Free text, such as \"2\" or \"500 g\"."),
            may("category", Kind::OneOf(shopping::CATEGORIES), "Aisle. Guessed from the name when absent."),
            may("note", Kind::Text, "A detail, such as a brand."),
        ],
    ),
    change(
        "check_shopping_item",
        "Tick a shopping item",
        "Marks an item as bought, or puts it back on the list.",
        "/shopping/{id}",
        &[must("id", Kind::Id, "Id given by list_shopping."), must("checked", Kind::YesNo, "true once bought.")],
    ),
    read("list_chores", "Chores", "The recurring chores, with who does them and when they are next due.", "/chores", &[]),
    add(
        "add_chore",
        "Add a chore",
        "Creates a chore that comes back.",
        "/chores",
        &[
            must("title", Kind::Text, "What has to be done."),
            must("frequency", Kind::OneOf(&["daily", "weekly", "monthly"]), "Unit of the interval."),
            must("interval", Kind::Whole, "Every how many days, weeks or months. 1 to 365."),
            must("start_date", Kind::Day, "First day it is due."),
            may("due_time", Kind::Time, "Time of the day."),
            may("assigned_to", Kind::Id, "Id given by list_people. Nobody in particular when absent."),
            may("description", Kind::Text, "How to do it."),
        ],
    ),
    add(
        "complete_chore",
        "Complete a chore",
        "Marks a chore as done for the date it was due.",
        "/chores/{id}/complete",
        &[must("id", Kind::Id, "Id given by list_chores."), must("due_date", Kind::Day, "The next_due date given by list_chores.")],
    ),
    read(
        "list_events",
        "Agenda",
        "The events of everyone between two moments.",
        "/events",
        &[must("from", Kind::When, "Start of the period."), must("to", Kind::When, "End of the period.")],
    ),
    add(
        "add_event",
        "Add an event",
        "Puts an event in the agenda of the person who connected this assistant.",
        "/events",
        &[
            must("title", Kind::Text, "Name of the event."),
            must("start_at", Kind::When, "Start."),
            must("end_at", Kind::When, "End, after the start."),
            may("all_day", Kind::YesNo, "Lasts the whole day."),
            may("location", Kind::Text, "Where."),
            may("description", Kind::Text, "Details."),
            may("category", Kind::OneOf(calendar::CATEGORIES), "personal when absent."),
            may("private", Kind::YesNo, "Others only see that the person is busy."),
        ],
    ),
    read("list_cars", "Cars", "The cars, who has them now and who booked them next.", "/cars", &[]),
    read("list_car_reasons", "Reasons to take a car", "The reasons accepted by reserve_car, with their priority.", "/car-reasons", &[]),
    add(
        "reserve_car",
        "Book a car",
        "Books a car. Refused, with the explanation, when someone else already has it.",
        "/cars/{id}/reserve",
        &[
            must("id", Kind::Id, "Id given by list_cars."),
            must("start_at", Kind::When, "Start."),
            must("end_at", Kind::When, "End."),
            must("reason_id", Kind::Id, "Id given by list_car_reasons."),
            may("reason", Kind::Text, "Required when reason_id is other."),
            may("destination", Kind::Text, "Where to."),
            may("note", Kind::Text, "Anything the others should know."),
        ],
    ),
    read("list_inventory", "Cupboards", "What is in stock, where, and until when.", "/inventory", &[]),
    change(
        "adjust_stock",
        "Change a quantity in stock",
        "Adds to or takes from the quantity of an item in stock.",
        "/inventory/{id}",
        &[must("id", Kind::Id, "Id given by list_inventory."), must("adjust", Kind::Amount, "Such as -1 when one was used.")],
    ),
    read("list_notes", "Notes", "The shared notes and checklists.", "/notes", &[]),
    add(
        "add_note",
        "Add a note",
        "Writes a note that everyone can read.",
        "/notes",
        &[must("title", Kind::Text, "Title."), may("content", Kind::Text, "Text of the note.")],
    ),
    read(
        "list_issues",
        "Things to fix",
        "What was reported as broken or missing.",
        "/issues",
        &[may("status", Kind::OneOf(&["open", "resolved", "all"]), "open when absent.")],
    ),
    add(
        "report_issue",
        "Report something to fix",
        "Reports something broken or missing. Everyone is notified.",
        "/issues",
        &[
            must("title", Kind::Text, "What is wrong."),
            may("description", Kind::Text, "Details."),
            may("category", Kind::OneOf(issues::CATEGORIES), "other when absent."),
            may("priority", Kind::OneOf(issues::PRIORITIES), "normal when absent."),
            may("location", Kind::Text, "Where in the house."),
            may("assigned_to", Kind::Id, "Id given by list_people."),
        ],
    ),
    read("list_rules", "House rules", "The rules of the house.", "/rules", &[]),
    read("read_chat", "Conversation", "The latest messages of the house conversation.", "/chat", &[]),
    add(
        "send_message",
        "Send a message",
        "Sends a message to everyone, in the name of the person who connected this assistant. Ask them first.",
        "/chat",
        &[must("body", Kind::Text, "The message.")],
    ),
];

pub fn find(name: &str) -> Option<&'static Tool> {
    TOOLS.iter().find(|tool| tool.name == name)
}

pub struct Call {
    pub path: String,
    pub body: Option<Value>,
}

impl Tool {
    fn only_reads(&self) -> bool {
        self.method == "GET"
    }

    pub fn describe(&self) -> Value {
        let properties: Map<String, Value> = self.inputs.iter().map(|i| (i.name.into(), i.schema())).collect();
        let required: Vec<&str> = self.inputs.iter().filter(|i| i.required).map(|i| i.name).collect();
        json!({
            "name": self.name,
            "title": self.title,
            "description": self.about,
            "inputSchema": { "type": "object", "properties": properties, "required": required, "additionalProperties": false },
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.only_reads(),
                "destructiveHint": false,
                "idempotentHint": self.only_reads(),
                "openWorldHint": false,
            },
        })
    }

    pub fn call(&self, arguments: &Map<String, Value>) -> Result<Call, String> {
        if let Some(unknown) = arguments.keys().find(|name| self.inputs.iter().all(|i| i.name != name.as_str())) {
            return Err(format!("{} does not take \"{unknown}\"", self.name));
        }
        let mut path = self.path.to_string();
        let mut rest = Map::new();
        for input in self.inputs {
            let Some(value) = arguments.get(input.name).filter(|v| !v.is_null()) else {
                if input.required {
                    return Err(format!("\"{}\" is missing", input.name));
                }
                continue;
            };
            input.check(value)?;
            let place = format!("{{{}}}", input.name);
            match value.as_str().filter(|_| path.contains(&place)) {
                Some(id) => path = path.replace(&place, id),
                None => drop(rest.insert(input.name.into(), value.clone())),
            }
        }
        if !self.only_reads() {
            return Ok(Call { path, body: Some(Value::Object(rest)) });
        }
        let query = rest.iter().fold(url::form_urlencoded::Serializer::new(String::new()), |mut query, (name, value)| {
            query.append_pair(name, value.as_str().unwrap_or_default());
            query
        });
        Ok(Call { path: format!("{path}?{}", { query }.finish()), body: None })
    }
}

impl Input {
    fn schema(&self) -> Value {
        let mut schema = match &self.kind {
            Kind::Text => json!({ "type": "string" }),
            Kind::Id => json!({ "type": "string", "pattern": "^[A-Za-z0-9_-]{1,64}$" }),
            Kind::When => json!({ "type": "string", "format": "date-time" }),
            Kind::Day => json!({ "type": "string", "format": "date" }),
            Kind::Time => json!({ "type": "string", "pattern": "^[0-2][0-9]:[0-5][0-9]$" }),
            Kind::Whole => json!({ "type": "integer" }),
            Kind::Amount => json!({ "type": "number" }),
            Kind::YesNo => json!({ "type": "boolean" }),
            Kind::OneOf(choices) => json!({ "type": "string", "enum": choices }),
        };
        let form = match self.kind {
            Kind::When => " ISO 8601 with the time zone, such as 2026-05-01T18:00:00+02:00.",
            Kind::Day => " Such as 2026-05-01.",
            Kind::Time => " Such as 18:30.",
            _ => "",
        };
        schema["description"] = json!(format!("{}{form}", self.about));
        schema
    }

    fn check(&self, value: &Value) -> Result<(), String> {
        let fits = match &self.kind {
            Kind::Text | Kind::Day | Kind::Time => value.is_string(),
            Kind::Id => value.as_str().is_some_and(is_id),
            Kind::When => value.as_str().is_some_and(|v| chrono::DateTime::parse_from_rfc3339(v).is_ok()),
            Kind::Whole => value.is_i64(),
            Kind::Amount => value.is_number(),
            Kind::YesNo => value.is_boolean(),
            Kind::OneOf(choices) => value.as_str().is_some_and(|v| choices.contains(&v)),
        };
        if fits { Ok(()) } else { Err(format!("\"{}\" is not valid. {}", self.name, self.schema()["description"].as_str().unwrap_or_default())) }
    }
}

fn is_id(value: &str) -> bool {
    (1..=64).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
