import type { OutsideKind, RoofKind, RoomId } from '../home/model';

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
	/** `null` while the app is locked. */
	calendar_token: string | null;
	group: 'family' | 'extended';
	relation: string | null;
	avatar_at: string | null;
	/** Chosen drawing, see components/Face.tsx. */
	face: string | null;
	/** Sections accessibles : cars, agenda, shopping, inventory, notes, issues, share, vault, house, chores, rules. */
	features: string[];
	house: HouseConfig;
	plugins: Plugin[];
	/** Icon this person picked, `null` to follow the house. */
	icon: string | null;
	locked: boolean;
	must_add_passkey: boolean;
	lock_minutes: number | null;
	require_passkey: boolean;
}

export interface Plugin {
	id: string;
	name: string;
	room: RoomId;
	reads: string[];
	adds: string[];
	page: string;
}

/** Set by the admin, the same for everyone. */
export interface HouseConfig {
	rooms: RoomId[];
	roof: RoofKind;
	/** Connected equipment that exists here. */
	equipment: OutsideKind[];
	/** Name of the home screen drawing, see home/styles.ts. */
	style: string;
	has_cars: boolean;
	/** The admin has been through the first setup. */
	ready: boolean;
	/** Icon for everyone, `null` to follow the seasons. */
	icon: string | null;
}

export interface Member {
	id: string;
	name: string;
	color: string;
	role: Role;
	group: 'family' | 'extended';
	relation: string | null;
	avatar_at: string | null;
	face: string | null;
}

export type ChoreFrequency = 'daily' | 'weekly' | 'monthly';

export interface ChoreCompletion {
	id: string;
	due_date: string;
	completed_at: string;
	user_id: string | null;
	user_name: string | null;
}

export interface Chore {
	id: string;
	title: string;
	description: string | null;
	frequency: ChoreFrequency;
	interval: number;
	start_date: string;
	next_due: string;
	due_time: string | null;
	assigned_to: string | null;
	assigned_to_name: string | null;
	assigned_to_color: string | null;
	paused: boolean;
	last_completion: ChoreCompletion | null;
	completed_today: boolean;
	undo_available: boolean;
	created_at: string;
	updated_at: string;
}

export interface ChoreList {
	today: string;
	chores: Chore[];
}

export interface ChoreLogEntry {
	id: string;
	title: string;
	source: 'chore' | 'quick';
	chore_id: string | null;
	completion_id: string | null;
	user_id: string | null;
	user_name: string | null;
	user_color: string | null;
	completed_at: string;
	undo_available: boolean;
}

export interface ChoreJournalData {
	today: string;
	day: string;
	timezone: string;
	entries: ChoreLogEntry[];
}

export interface HouseRule {
	id: string;
	title: string;
	body: string;
	category: 'house' | 'cars' | 'animals' | 'other';
	created_by_name: string | null;
	updated_by_name: string | null;
	created_at: string;
	updated_at: string;
}

export interface Car {
	id: string;
	name: string;
	plate: string | null;
	color: string;
	is_electric: boolean;
	/** Drawing of the car, see components/CarShape.tsx. */
	shape: string | null;
	/** Only while an electric car is parked. */
	charge: 'charging' | 'charged' | null;
	charge_at: string | null;
	seats: number | null;
	mileage: number | null;
	notes: string | null;
	archived: boolean;
	created_at: string;
	photo_at: string | null;
}

export type TripStatus = 'planned' | 'ongoing' | 'done' | 'cancelled';
export type ChargeStatus = 'needs_charge' | 'charging' | 'level';

export interface CarTripReason {
	id: string;
	label: string;
	priority: Priority;
}

export interface CarNotification {
	id: string;
	trip_id: string;
	title: string;
	body: string;
	created_at: string;
	read_at: string | null;
}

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
	created_at: string;
	destination: string | null;
	note: string | null;
	reason_id: string | null;
	reason: string | null;
	priority: Priority;
	public_transport_impossible: boolean;
	cancellation_reason: string | null;
	superseded_by: string | null;
	km_start: number | null;
	km_end: number | null;
	fuel_low: boolean;
	charge_status: ChargeStatus | null;
	battery_percent: number | null;
	fuel_full: boolean | null;
	fuel_percent: number | null;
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
	photo_count: number;
	cover_photo: string | null;
}

export interface IssuePhoto {
	id: string;
	user_id: string | null;
	user_name: string | null;
	created_at: string;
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
	photos: IssuePhoto[];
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
	shopping: string[];
	expiring: InventoryItem[];
	low_stock: InventoryItem[];
	activity: Activity[];
	chat: { unread: number; last: ChatMessage | null } | null;
}

export interface ChatMessage {
	id: number;
	user_id: string | null;
	user_name: string | null;
	user_color: string | null;
	body: string;
	created_at: string;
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

export interface ShoppingItem {
	id: string;
	name: string;
	quantity: string | null;
	category: string;
	note: string | null;
	added_by: string | null;
	added_by_name: string | null;
	added_by_color: string | null;
	checked: boolean;
	checked_by_name: string | null;
	checked_at: string | null;
	created_at: string;
}

export interface ShoppingSuggestion {
	name: string;
	category: string;
	count: number;
}

export interface Clip {
	id: string;
	kind: 'text' | 'file';
	text: string | null;
	file_name: string | null;
	mime: string | null;
	size: number | null;
	pinned: boolean;
	created_by: string | null;
	created_by_name: string | null;
	created_by_color: string | null;
	created_at: string;
}

export interface DeviceAction {
	key: string;
	label: string;
	payload?: unknown;
	confirm?: boolean;
}

export interface DeviceAlertRule {
	event: string;
	title: string;
	body: string;
	enabled: boolean;
}

export interface IotAlert {
	id: string;
	device_id: string;
	device_name: string;
	event: string;
	title: string;
	body: string;
	trigger_count: number;
	last_triggered_at: string;
	created_at: string;
	resolved_at: string | null;
	resolved_by: string | null;
}

export interface Device {
	id: string;
	name: string;
	kind: string;
	description: string | null;
	actions: DeviceAction[];
	alert_rules: DeviceAlertRule[];
	online: boolean;
	last_seen_at: string | null;
	last_state: Record<string, unknown> | unknown[] | string | number | boolean | null;
	disabled: boolean;
	created_at: string;
	token_prefix?: string;
	last_ip?: string | null;
}

export interface DeviceCommand {
	id: string;
	device_id: string;
	action: string;
	payload: string | null;
	status: 'pending' | 'delivered' | 'done' | 'failed' | 'expired';
	result: string | null;
	requested_by_name: string | null;
	created_at: string;
	delivered_at: string | null;
	completed_at: string | null;
}

export interface InventoryItem {
	id: string;
	name: string;
	quantity: number;
	unit: string | null;
	location: string;
	category: string;
	expires_on: string | null;
	min_quantity: number | null;
	note: string | null;
	updated_by_name: string | null;
	updated_at: string;
}

export interface VaultEntry {
	id: string;
	kind: 'link' | 'password' | 'code' | 'wifi' | 'note';
	title: string;
	url: string | null;
	username: string | null;
	has_secret: boolean;
	protected: boolean;
	audience: 'family' | 'all';
	notes: string | null;
	pinned: boolean;
	updated_by_name: string | null;
	updated_at: string;
}
