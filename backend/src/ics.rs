//! Lecture de flux iCalendar (emplois du temps externes : Google, Outlook, Pronote…) et
//! génération du flux ICS exporté.

use std::{
    collections::HashSet,
    io::BufReader,
    str::FromStr,
    time::Instant,
};

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use ical::property::Property;

/// A calendar comes from anywhere: reading it never takes longer than this…
const MAX_TIME: std::time::Duration = std::time::Duration::from_secs(5);
/// …nor gives more events than this.
const MAX_EVENTS: usize = 5000;
/// Longest event kept as is.
const MAX_DAYS: i64 = 366;

#[derive(Debug, Clone)]
#[allow(dead_code)] // `uid` gardé pour le debug
pub struct ImportedEvent {
    pub uid: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub all_day: bool,
}

/// Instant ICS décodé, avec le fuseau dans lequel il est exprimé (utile pour les RRULE).
#[derive(Debug, Clone, Copy)]
struct IcsTime {
    utc: DateTime<Utc>,
    tz: Option<Tz>, // None = UTC explicite (suffixe Z)
    all_day: bool,
}

fn prop<'a>(props: &'a [Property], name: &str) -> Option<&'a Property> {
    props.iter().find(|p| p.name.eq_ignore_ascii_case(name))
}

fn param<'a>(p: &'a Property, name: &str) -> Option<&'a str> {
    p.params
        .as_ref()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .and_then(|(_, v)| v.first())
        .map(String::as_str)
}

fn text(p: Option<&Property>) -> Option<String> {
    p.and_then(|p| p.value.clone())
        .map(|v| v.replace("\\n", "\n").replace("\\N", "\n").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\"))
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn local_to_utc(tz: Tz, naive: NaiveDateTime) -> Option<DateTime<Utc>> {
    // Heure inexistante (passage à l'heure d'été) : on décale d'une heure.
    tz.from_local_datetime(&naive)
        .earliest()
        .or_else(|| tz.from_local_datetime(&(naive + Duration::hours(1))).earliest())
        .map(|d| d.with_timezone(&Utc))
}

fn parse_value(value: &str, tzid: Option<&str>, default_tz: Tz) -> Option<IcsTime> {
    read_value(value, tzid, default_tz).filter(|t| crate::util::sensible(&t.utc))
}

fn read_value(value: &str, tzid: Option<&str>, default_tz: Tz) -> Option<IcsTime> {
    let v = value.trim();
    if v.len() == 8 {
        let d = NaiveDate::parse_from_str(v, "%Y%m%d").ok()?;
        return Some(IcsTime { utc: local_to_utc(default_tz, d.and_hms_opt(0, 0, 0)?)?, tz: Some(default_tz), all_day: true });
    }
    if let Some(stripped) = v.strip_suffix('Z') {
        let n = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S").ok()?;
        return Some(IcsTime { utc: Utc.from_utc_datetime(&n), tz: None, all_day: false });
    }
    let n = NaiveDateTime::parse_from_str(v, "%Y%m%dT%H%M%S").ok()?;
    // Les TZID non IANA (ex. "Romance Standard Time" d'Outlook) retombent sur le fuseau de la maison.
    let tz = tzid.and_then(|t| Tz::from_str(t.trim_matches('"')).ok()).unwrap_or(default_tz);
    Some(IcsTime { utc: local_to_utc(tz, n)?, tz: Some(tz), all_day: false })
}

fn parse_prop_time(p: &Property, default_tz: Tz) -> Option<IcsTime> {
    parse_value(p.value.as_deref()?, param(p, "TZID"), default_tz)
}

/// Durée ISO 8601 simple (P1D, PT1H30M, P1W…).
fn parse_duration(s: &str) -> Option<Duration> {
    let s = s.trim();
    let (neg, s) = s.strip_prefix('-').map(|r| (true, r)).unwrap_or((false, s.trim_start_matches('+')));
    let s = s.strip_prefix('P')?;
    let mut total = Duration::zero();
    let mut num = String::new();
    let mut in_time = false;
    for c in s.chars() {
        match c {
            'T' => in_time = true,
            '0'..='9' => num.push(c),
            _ => {
                let n: i64 = num.parse().ok()?;
                num.clear();
                let part = match (c, in_time) {
                    ('W', _) => Duration::try_weeks(n),
                    ('D', _) => Duration::try_days(n),
                    ('H', true) => Duration::try_hours(n),
                    ('M', true) => Duration::try_minutes(n),
                    ('S', true) => Duration::try_seconds(n),
                    _ => None,
                }?;
                total = total.checked_add(&part)?;
            }
        }
    }
    Some(if neg { -total } else { total })
}

fn fmt_for_rrule(t: DateTime<Utc>, tz: Option<Tz>) -> String {
    match tz {
        None => format!(":{}", t.format("%Y%m%dT%H%M%SZ")),
        Some(tz) => format!(";TZID={}:{}", tz.name(), t.with_timezone(&tz).format("%Y%m%dT%H%M%S")),
    }
}

/// Développe les occurrences d'un événement récurrent dans la fenêtre [from, to].
fn expand(start: IcsTime, props: &[Property], default_tz: Tz, from: DateTime<Utc>, to: DateTime<Utc>, deadline: Instant) -> anyhow::Result<Vec<DateTime<Utc>>> {
    let mut lines = vec![format!("DTSTART{}", fmt_for_rrule(start.utc, start.tz))];
    for p in props.iter().filter(|p| p.name.eq_ignore_ascii_case("RRULE")) {
        let mut rule = p.value.clone().unwrap_or_default().to_ascii_uppercase();
        // No timetable repeats several times a day this way, and going through one takes ages.
        anyhow::ensure!(!["SECONDLY", "MINUTELY", "HOURLY"].iter().any(|f| rule.contains(f)), "répétition trop fréquente");
        // UNTIL au format date seule : incompatible avec un DTSTART horodaté, on le convertit.
        if let Some(pos) = rule.find("UNTIL=") {
            let rest = &rule[pos + 6..];
            let end = rest.find(';').unwrap_or(rest.len());
            let until = &rest[..end];
            if until.len() == 8 {
                let fixed = format!("{until}T235959Z");
                rule = format!("{}{}{}", &rule[..pos + 6], fixed, &rest[end..]);
            } else if !until.ends_with('Z') {
                if let Some(t) = parse_value(until, None, start.tz.unwrap_or(default_tz)) {
                    rule = format!("{}{}{}", &rule[..pos + 6], t.utc.format("%Y%m%dT%H%M%SZ"), &rest[end..]);
                }
            }
        }
        lines.push(format!("RRULE:{rule}"));
    }
    for p in props.iter().filter(|p| p.name.eq_ignore_ascii_case("EXDATE")) {
        for v in p.value.as_deref().unwrap_or("").split(',') {
            if let Some(t) = parse_value(v, param(p, "TZID"), default_tz) {
                lines.push(format!("EXDATE{}", fmt_for_rrule(t.utc, start.tz)));
            }
        }
    }
    let set = rrule::RRuleSet::from_str(&lines.join("\n"))?.limit();
    let mut dates = Vec::new();
    for date in &set {
        let date = date.with_timezone(&Utc);
        if date > to || dates.len() >= 1000 || Instant::now() > deadline {
            break;
        }
        if date >= from {
            dates.push(date);
        }
    }
    Ok(dates)
}

/// Lit un flux ICS et renvoie les occurrences qui chevauchent [from, to].
pub fn parse_ics(body: &str, default_tz: Tz, from: DateTime<Utc>, to: DateTime<Utc>) -> anyhow::Result<Vec<ImportedEvent>> {
    let mut out = Vec::new();
    let mut skipped = 0usize;
    let deadline = Instant::now() + MAX_TIME;
    for cal in ical::IcalParser::new(BufReader::new(body.as_bytes())) {
        let cal = cal?;
        // Occurrences modifiées individuellement (RECURRENCE-ID) : remplacent celles de la série.
        let overrides: HashSet<(String, i64)> = cal
            .events
            .iter()
            .filter_map(|e| {
                let uid = text(prop(&e.properties, "UID"))?;
                let rid = parse_prop_time(prop(&e.properties, "RECURRENCE-ID")?, default_tz)?;
                Some((uid, rid.utc.timestamp()))
            })
            .collect();

        for ev in &cal.events {
            anyhow::ensure!(Instant::now() < deadline, "ce calendrier est trop long à lire");
            if out.len() >= MAX_EVENTS {
                break;
            }
            let p = &ev.properties;
            if text(prop(p, "STATUS")).is_some_and(|s| s.eq_ignore_ascii_case("CANCELLED")) {
                continue;
            }
            let Some(start) = prop(p, "DTSTART").and_then(|d| parse_prop_time(d, default_tz)) else {
                skipped += 1;
                continue;
            };
            let duration = match prop(p, "DTEND").and_then(|d| parse_prop_time(d, default_tz)) {
                Some(end) if end.utc > start.utc => end.utc - start.utc,
                _ => prop(p, "DURATION")
                    .and_then(|d| d.value.as_deref())
                    .and_then(parse_duration)
                    .filter(|d| *d > Duration::zero())
                    .unwrap_or(if start.all_day { Duration::days(1) } else { Duration::hours(1) }),
            }
            .min(Duration::days(MAX_DAYS));
            let uid = text(prop(p, "UID")).unwrap_or_else(|| format!("nouid-{}", start.utc.timestamp()));
            let base = ImportedEvent {
                uid: uid.clone(),
                title: text(prop(p, "SUMMARY")).unwrap_or_else(|| "(sans titre)".into()),
                description: text(prop(p, "DESCRIPTION")),
                location: text(prop(p, "LOCATION")),
                start: start.utc,
                end: start.utc + duration,
                all_day: start.all_day,
            };

            let is_override = prop(p, "RECURRENCE-ID").is_some();
            if prop(p, "RRULE").is_some() && !is_override {
                let starts = match expand(start, p, default_tz, from - duration, to, deadline) {
                    Ok(s) => s,
                    Err(e) => {
                        tracing::debug!("RRULE ignorée ({uid}): {e}");
                        skipped += 1;
                        continue;
                    }
                };
                for s in starts {
                    if overrides.contains(&(uid.clone(), s.timestamp())) {
                        continue;
                    }
                    out.push(ImportedEvent { start: s, end: s + duration, ..base.clone() });
                }
            } else if base.start < to && base.end > from {
                out.push(base);
            }
        }
    }
    if skipped > 0 {
        tracing::info!("{skipped} événement(s) ICS ignoré(s) (format non géré)");
    }
    Ok(out)
}

// --- Export --------------------------------------------------------------------------------

pub struct ExportEvent {
    pub uid: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub all_day: bool,
}

fn escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace('\n', "\\n").replace('\r', "")
}

/// Replie les lignes à 75 octets comme l'exige la RFC 5545.
fn fold(line: &str) -> String {
    let mut out = String::new();
    let mut len = 0;
    for c in line.chars() {
        let w = c.len_utf8();
        if len + w > 74 {
            out.push_str("\r\n ");
            len = 1;
        }
        out.push(c);
        len += w;
    }
    out.push_str("\r\n");
    out
}

pub fn render_ics(name: &str, tz: Tz, events: &[ExportEvent]) -> String {
    let mut s = String::new();
    for l in ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//home.linv.dev//Hub familial//FR", "CALSCALE:GREGORIAN"] {
        s.push_str(&fold(l));
    }
    s.push_str(&fold(&format!("X-WR-CALNAME:{}", escape(name))));
    s.push_str(&fold(&format!("X-WR-TIMEZONE:{}", tz.name())));
    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    for e in events {
        s.push_str(&fold("BEGIN:VEVENT"));
        s.push_str(&fold(&format!("UID:{}", escape(&e.uid))));
        s.push_str(&fold(&format!("DTSTAMP:{stamp}")));
        if e.all_day {
            let start = e.start.with_timezone(&tz).date_naive();
            let end = e.end.with_timezone(&tz).date_naive().max(start + Duration::days(1));
            s.push_str(&fold(&format!("DTSTART;VALUE=DATE:{}", start.format("%Y%m%d"))));
            s.push_str(&fold(&format!("DTEND;VALUE=DATE:{}", end.format("%Y%m%d"))));
        } else {
            s.push_str(&fold(&format!("DTSTART:{}", e.start.format("%Y%m%dT%H%M%SZ"))));
            s.push_str(&fold(&format!("DTEND:{}", e.end.format("%Y%m%dT%H%M%SZ"))));
        }
        s.push_str(&fold(&format!("SUMMARY:{}", escape(&e.title))));
        if let Some(d) = &e.description {
            s.push_str(&fold(&format!("DESCRIPTION:{}", escape(d))));
        }
        if let Some(l) = &e.location {
            s.push_str(&fold(&format!("LOCATION:{}", escape(l))));
        }
        s.push_str(&fold("END:VEVENT"));
    }
    s.push_str(&fold("END:VCALENDAR"));
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a@x\r\nDTSTART;TZID=Europe/Paris:20261102T080000\r\nDTEND;TZID=Europe/Paris:20261102T120000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4\r\nEXDATE;TZID=Europe/Paris:20261109T080000\r\nSUMMARY:Cours\\, maths\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:a@x\r\nRECURRENCE-ID;TZID=Europe/Paris:20261116T080000\r\nDTSTART;TZID=Europe/Paris:20261116T100000\r\nDTEND;TZID=Europe/Paris:20261116T140000\r\nSUMMARY:Cours déplacé\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:b@x\r\nDTSTART;VALUE=DATE:20261110\r\nSUMMARY:Férié\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn parses_recurrence_exdate_and_override() {
        let from = Utc.with_ymd_and_hms(2026, 11, 1, 0, 0, 0).unwrap();
        let to = Utc.with_ymd_and_hms(2026, 12, 31, 0, 0, 0).unwrap();
        let evs = parse_ics(SAMPLE, chrono_tz::Europe::Paris, from, to).unwrap();
        let cours: Vec<_> = evs.iter().filter(|e| e.title == "Cours, maths").collect();
        // 4 occurrences - 1 EXDATE - 1 remplacée par RECURRENCE-ID
        assert_eq!(cours.len(), 2, "{evs:#?}");
        assert_eq!(cours[0].start, Utc.with_ymd_and_hms(2026, 11, 2, 7, 0, 0).unwrap());
        assert_eq!(cours[0].end - cours[0].start, Duration::hours(4));
        assert!(evs.iter().any(|e| e.title == "Cours déplacé"));
        let ferie = evs.iter().find(|e| e.title == "Férié").unwrap();
        assert!(ferie.all_day);
        assert_eq!(ferie.end - ferie.start, Duration::days(1));
    }

    fn calendar(event: &str) -> String {
        format!("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a@x\r\n{event}\r\nSUMMARY:X\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n")
    }

    #[test]
    fn hostile_calendars_are_read_quickly_and_without_stopping_the_hub() {
        let from = Utc.with_ymd_and_hms(2026, 11, 1, 0, 0, 0).unwrap();
        let to = Utc.with_ymd_and_hms(2027, 4, 30, 0, 0, 0).unwrap();
        let read = |event: &str| parse_ics(&calendar(event), chrono_tz::Europe::Paris, from, to).unwrap().len();
        let started = Instant::now();
        assert_eq!(read("DTSTART:20200101T000000Z\r\nRRULE:FREQ=SECONDLY"), 0);
        assert_eq!(read("DTSTART:20200101T000000Z\r\nRRULE:freq=minutely;interval=2"), 0);
        assert_eq!(read("DTSTART:20200101T000000Z\r\nRRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30"), 0, "never happens");
        assert_eq!(read("DTSTART:20200101T000000Z\r\nRRULE:FREQ=DAILY;BYHOUR=0,1,2,3,4,5,6,7,8,9;BYMINUTE=0,1,2,3,4,5,6,7,8,9;BYSECOND=0,1,2,3,4,5,6,7,8,9"), 1000);
        assert_eq!(read("DTSTART:99991231T000000Z"), 0);
        assert_eq!(read("DTSTART:20261110T000000Z\r\nDURATION:P99999999999999W"), 1);
        assert_eq!(read("DTSTART:20261110T000000Z\r\nDURATION:P9000000W"), 1);
        assert!(started.elapsed() < MAX_TIME, "{:?}", started.elapsed());
        // An ordinary timetable that began long ago still works.
        assert_eq!(read("DTSTART;TZID=Europe/Paris:20150907T080000\r\nRRULE:FREQ=WEEKLY;UNTIL=20261201"), 5);
    }

    #[test]
    fn durations() {
        assert_eq!(parse_duration("PT1H30M"), Some(Duration::minutes(90)));
        assert_eq!(parse_duration("P1D"), Some(Duration::days(1)));
        assert_eq!(parse_duration("P2W"), Some(Duration::weeks(2)));
        assert_eq!(parse_duration("P99999999999999W"), None);
    }

    #[test]
    fn export_roundtrip() {
        let ev = ExportEvent {
            uid: "1".into(),
            title: "Réunion, importante".into(),
            description: None,
            location: None,
            start: Utc.with_ymd_and_hms(2026, 11, 2, 7, 0, 0).unwrap(),
            end: Utc.with_ymd_and_hms(2026, 11, 2, 8, 0, 0).unwrap(),
            all_day: false,
        };
        let out = render_ics("Maison", chrono_tz::Europe::Paris, &[ev]);
        let from = Utc.with_ymd_and_hms(2026, 11, 1, 0, 0, 0).unwrap();
        let to = Utc.with_ymd_and_hms(2026, 11, 3, 0, 0, 0).unwrap();
        let back = parse_ics(&out, chrono_tz::Europe::Paris, from, to).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].title, "Réunion, importante");
    }
}
