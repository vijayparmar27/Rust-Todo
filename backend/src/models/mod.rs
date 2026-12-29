use std::fmt;
use std::str::FromStr;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use utoipa::ToSchema;
use uuid::Uuid;

pub const ROLE_ADMIN: &str = "admin";
pub const ROLE_STAFF: &str = "staff";
pub const PERMISSION_MODULES: [&str; 3] = ["tasks", "users", "roles"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PermissionAction {
    Read,
    Write,
    Delete,
}

impl PermissionAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Write => "write",
            Self::Delete => "delete",
        }
    }
}

#[derive(Debug, Clone, FromRow)]
pub struct RolePermissionRow {
    pub role_id: Uuid,
    pub module: String,
    pub can_read: bool,
    pub can_write: bool,
    pub can_delete: bool,
}

/// Normalizes a role name or slug into lowercase snake_case and validates
/// `^[a-z][a-z0-9_]{1,39}$`.
pub fn normalize_role_slug(input: &str) -> Result<String, String> {
    let mut out = String::new();
    let mut last_underscore = false;
    for ch in input.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_underscore = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_')
            && !out.is_empty()
            && !last_underscore
        {
            out.push('_');
            last_underscore = true;
        }
    }
    let slug = out.trim_end_matches('_').to_string();
    if slug.len() < 2 || slug.len() > 40 {
        return Err("Role slug must be between 2 and 40 characters.".to_string());
    }
    let first = slug.chars().next().unwrap_or('0');
    if !first.is_ascii_lowercase() {
        return Err("Role slug must start with a lowercase letter.".to_string());
    }
    if !slug
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    {
        return Err(
            "Role slug may contain only lowercase letters, digits, and underscores.".to_string(),
        );
    }
    Ok(slug)
}

#[derive(Debug, Clone, FromRow)]
pub struct RoleRow {
    pub id: Uuid,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub is_system: bool,
    pub can_manage_workspace: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct RoleWithCountRow {
    pub id: Uuid,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub is_system: bool,
    pub can_manage_workspace: bool,
    pub user_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    #[default]
    Todo,
    InProgress,
    Done,
}

impl TaskStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Todo => "todo",
            Self::InProgress => "in_progress",
            Self::Done => "done",
        }
    }
}

impl fmt::Display for TaskStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for TaskStatus {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "todo" => Ok(Self::Todo),
            "in_progress" => Ok(Self::InProgress),
            "done" => Ok(Self::Done),
            other => Err(format!("invalid task status: {other}")),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TaskPriority {
    Low,
    #[default]
    Medium,
    High,
}

impl TaskPriority {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }
}

impl fmt::Display for TaskPriority {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for TaskPriority {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "low" => Ok(Self::Low),
            "medium" => Ok(Self::Medium),
            "high" => Ok(Self::High),
            other => Err(format!("invalid task priority: {other}")),
        }
    }
}

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub hashed_password: String,
    pub role: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct TaskWithAssigneeRow {
    pub id: Uuid,
    pub title: String,
    pub description: String,
    pub status: String,
    pub priority: String,
    pub created_by_id: Uuid,
    pub created_by_email: String,
    pub assigned_to_id: Option<Uuid>,
    pub assigned_to_email: Option<String>,
    pub attachment_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct TaskAttachmentRow {
    pub id: Uuid,
    pub task_id: Uuid,
    pub original_filename: String,
    pub stored_filename: String,
    pub content_type: String,
    pub size_bytes: i64,
    pub uploaded_by_id: Uuid,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct TwoFactorChallengeRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub code_hash: String,
    pub attempts: i32,
    pub expires_at: DateTime<Utc>,
    pub used_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct EmailLogRow {
    pub id: Uuid,
    pub recipient_email: String,
    pub subject: String,
    pub challenge_id: Option<Uuid>,
    pub status: String,
    pub sent_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn role_slug_normalizes_and_rejects_invalid_values() {
        assert_eq!(normalize_role_slug("QA Engineer").unwrap(), "qa_engineer");
        assert_eq!(
            normalize_role_slug("  project-manager_1 ").unwrap(),
            "project_manager_1"
        );
        assert!(normalize_role_slug("a").is_err());
        assert!(normalize_role_slug("123role").is_err());
        assert!(normalize_role_slug("!!!").is_err());
    }

    #[test]
    fn task_status_parses_and_rejects_unknown_values() {
        assert_eq!(TaskStatus::from_str("todo").unwrap(), TaskStatus::Todo);
        assert_eq!(
            TaskStatus::from_str("in_progress").unwrap(),
            TaskStatus::InProgress
        );
        assert_eq!(TaskStatus::from_str("done").unwrap(), TaskStatus::Done);
        assert!(TaskStatus::from_str("blocked").is_err());
    }

    #[test]
    fn task_priority_parses_and_rejects_unknown_values() {
        assert_eq!(TaskPriority::from_str("low").unwrap(), TaskPriority::Low);
        assert_eq!(
            TaskPriority::from_str("medium").unwrap(),
            TaskPriority::Medium
        );
        assert_eq!(TaskPriority::from_str("high").unwrap(), TaskPriority::High);
        assert!(TaskPriority::from_str("urgent").is_err());
    }
}
