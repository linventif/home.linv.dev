export type Role = 'admin' | 'member';

export interface Me {
	id: string;
	username: string;
	email: string | null;
	name: string;
	color: string;
	role: Role;
	has_password: boolean;
	passkeys: number;
	calendar_token: string;
}

export interface Member {
	id: string;
	name: string;
	color: string;
	role: Role;
}

export interface Car {
	id: string;
	name: string;
	plate: string | null;
	color: string;
	seats: number | null;
	mileage: number | null;
	notes: string | null;
	archived: boolean;
	created_at: string;
}

export type TripStatus = 'planned' | 'ongoing' | 'done' | 'cancelled';

export interface Trip {
	id: string;
	car_id: string;
	car_name: string;
	car_color: string;
	user_id: string;
	user_name: string;
	user_color: string;
	status: TripStatus;
	start_at: string;
	end_at: string | null;
	returned_at: string | null;
	destination: string | null;
	note: string | null;
	km_start: number | null;
	km_end: number | null;
	fuel_low: boolean;
}

export interface CarWithStatus extends Car {
	current: Trip | null;
	upcoming: Trip[];
	last: Trip | null;
}

export type Recurrence = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface EventRow {
	id: string;
	user_id: string;
	user_name: string;
	user_color: string;
	title: string;
	description: string | null;
	location: string | null;
	category: string;
	start_at: string;
	end_at: string;
	all_day: boolean;
	private: boolean;
	recurrence: Recurrence | null;
	recurrence_until: string | null;
	feed_id: string | null;
}

export interface Occurrence extends EventRow {
	key: string;
	occurrence_start: string;
	occurrence_end: string;
	editable: boolean;
}

export interface Feed {
	id: string;
	user_id: string;
	name: string;
	url: string;
	category: string;
	last_sync_at: string | null;
	last_error: string | null;
}

export interface ChecklistItem {
	id: string;
	text: string;
	done: boolean;
}

export interface Note {
	id: string;
	title: string;
	content: string;
	kind: 'note' | 'checklist';
	items: ChecklistItem[];
	color: string | null;
	pinned: boolean;
	archived: boolean;
	created_by_name: string | null;
	updated_by_name: string | null;
	created_at: string;
	updated_at: string;
}

export type IssueStatus = 'open' | 'in_progress' | 'resolved';
export type Priority = 'low' | 'normal' | 'high';

export interface Issue {
	id: string;
	title: string;
	description: string | null;
	category: string;
	location: string | null;
	priority: Priority;
	status: IssueStatus;
	reported_by: string | null;
	reported_by_name: string | null;
	assigned_to: string | null;
	assigned_to_name: string | null;
	resolved_by_name: string | null;
	resolved_at: string | null;
	created_at: string;
	updated_at: string;
	comment_count: number;
}

export interface Comment {
	id: string;
	user_id: string | null;
	user_name: string | null;
	user_color: string | null;
	body: string;
	created_at: string;
}

export interface IssueDetail extends Issue {
	comments: Comment[];
}

export interface Activity {
	id: number;
	user_id: string | null;
	user_name: string | null;
	user_color: string | null;
	kind: string;
	summary: string;
	entity_id: string | null;
	created_at: string;
}

export interface Dashboard {
	cars: CarWithStatus[];
	events: Occurrence[];
	open_issues: Issue[];
	pinned_notes: Note[];
	activity: Activity[];
}

export interface PoolReading {
	id: string;
	poolTemp: number;
	outTemp: number;
	relayState: boolean;
	forceState: 'ON' | 'OFF' | 'AUTO';
	createdAt: string;
}

export interface HomeOverview {
	iot_configured: boolean;
	pool: PoolReading | null;
	error?: string;
}
