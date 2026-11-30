use std::{collections::VecDeque, sync::Mutex};

use anyhow::Context;
use chrono::{DateTime, Utc};
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::header::ContentType,
    transport::smtp::authentication::Credentials,
};
use serde::Serialize;

use crate::config::SmtpConfig;

#[derive(Clone, Serialize)]
pub struct OutboxEntry {
    pub at: DateTime<Utc>,
    pub to: String,
    pub subject: String,
    pub body: String,
}

/// Envoi d'e-mails. Sans SMTP configuré, les messages sont journalisés et gardés en mémoire
/// (visibles dans le tableau de bord admin), ce qui permet d'amorcer l'instance sans serveur mail.
pub struct Mailer {
    transport: Option<(AsyncSmtpTransport<Tokio1Executor>, String)>,
    pub outbox: Mutex<VecDeque<OutboxEntry>>,
}

impl Mailer {
    pub fn new(cfg: Option<&SmtpConfig>) -> anyhow::Result<Self> {
        let transport = match cfg {
            None => None,
            Some(c) => {
                let mut b = match c.security.as_str() {
                    "tls" => AsyncSmtpTransport::<Tokio1Executor>::relay(&c.host)?,
                    "none" => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&c.host),
                    _ => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&c.host)?,
                }
                .port(c.port);
                if let (Some(u), Some(p)) = (&c.username, &c.password) {
                    b = b.credentials(Credentials::new(u.clone(), p.clone()));
                }
                Some((b.build(), c.from.clone()))
            }
        };
        Ok(Self { transport, outbox: Mutex::new(VecDeque::new()) })
    }

    pub fn is_configured(&self) -> bool {
        self.transport.is_some()
    }

    pub async fn send(&self, to: &str, subject: &str, body: String) -> anyhow::Result<()> {
        match &self.transport {
            Some((t, from)) => {
                let msg = Message::builder()
                    .from(from.parse().context("SMTP_FROM invalide")?)
                    .to(to.parse().context("destinataire invalide")?)
                    .subject(subject)
                    .header(ContentType::TEXT_PLAIN)
                    .body(body)?;
                t.send(msg).await.context("envoi SMTP")?;
            }
            None => {
                tracing::warn!(%to, %subject, "SMTP non configuré, e-mail non envoyé:\n{body}");
                let mut q = self.outbox.lock().unwrap();
                if q.len() >= 50 {
                    q.pop_front();
                }
                q.push_back(OutboxEntry { at: Utc::now(), to: to.into(), subject: subject.into(), body });
            }
        }
        Ok(())
    }
}
