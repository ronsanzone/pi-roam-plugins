// The plugin's one way to Reminders: a small program that asks EventKit, Apple's own interface, and nothing else. It
// reads a request per line on its input and answers a line for each: {id, method, params} → {id, result} or {id, error}.
// {"event":"changed"} says that something changed in Reminders, here or on another device. Built by `helper.ts`.
import AppKit
import EventKit

// macOS asks for the program that started this one, which is Pi's server and may not ask for Reminders. So it starts
// itself anew, in place, as a program that answers for itself: the question then names "Apple for Pi".
@_silgen_name("responsibility_spawnattrs_setdisclaim")
func setDisclaim(_ attributes: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

if getenv("APPLE_FOR_PI_ITSELF") == nil {
	setenv("APPLE_FOR_PI_ITSELF", "1", 1)
	var attributes: posix_spawnattr_t?
	posix_spawnattr_init(&attributes)
	posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETEXEC))
	_ = setDisclaim(&attributes, 1)
	var arguments: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.map { strdup($0) } + [nil]
	let failed = posix_spawn(nil, Bundle.main.executablePath!, nil, &attributes, &arguments, environ)
	fputs("couldn't start itself: \(failed)\n", stderr)
	exit(1)
}

struct Refusal: Error { let text: String }
typealias Fields = [String: Any]

let store = EKEventStore()

func say(_ line: Fields) {
	guard let data = try? JSONSerialization.data(withJSONObject: line) else { return }
	FileHandle.standardOutput.write(data + Data("\n".utf8))
}

func access() -> String {
	switch EKEventStore.authorizationStatus(for: .reminder) {
	case .fullAccess: return "allowed"
	case .notDetermined: return "unasked"
	default: return "refused"
	}
}

/// "2027-01-08" for a day, "2027-01-08T15:00" for a time on it: as this Mac's clock has it.
func written(_ due: DateComponents?) -> Any {
	guard let due, let year = due.year, let month = due.month, let day = due.day else { return NSNull() }
	let date = String(format: "%04d-%02d-%02d", year, month, day)
	guard let hour = due.hour else { return date }
	// One set in another time zone is said in this Mac's.
	if let zone = due.timeZone, zone != TimeZone.current, let moment = Calendar.current.date(from: due) {
		return written(Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: moment))
	}
	return date + String(format: "T%02d:%02d", hour, due.minute ?? 0)
}

func dueOf(_ text: String) throws -> DateComponents {
	let parts = text.split(whereSeparator: { "-T:".contains($0) }).compactMap { Int($0) }
	var due = DateComponents()
	due.calendar = Calendar(identifier: .gregorian)
	guard parts.count == 3 || parts.count == 5 else { throw Refusal(text: "not a date: \(text)") }
	(due.year, due.month, due.day) = (parts[0], parts[1], parts[2])
	if parts.count == 5 {
		(due.hour, due.minute) = (parts[3], parts[4])
		due.timeZone = TimeZone.current
	}
	guard due.isValidDate else { throw Refusal(text: "not a date: \(text)") }
	return due
}

/// A due time alone makes no sound: it is the alarm that goes off on the phone.
func setDue(_ reminder: EKReminder, _ text: String?) throws {
	let due = try text.map(dueOf)
	for alarm in reminder.alarms ?? [] where alarm.structuredLocation == nil { reminder.removeAlarm(alarm) }
	reminder.dueDateComponents = due
	if let due, due.hour != nil, let moment = due.date { reminder.addAlarm(EKAlarm(absoluteDate: moment)) }
}

func told(_ reminder: EKReminder) -> Fields {
	[
		"id": reminder.calendarItemIdentifier,
		"list": reminder.calendar?.calendarIdentifier ?? "",
		"title": reminder.title ?? "",
		"notes": reminder.notes ?? "",
		"due": written(reminder.dueDateComponents),
		"repeats": reminder.hasRecurrenceRules,
		"done": reminder.isCompleted,
	]
}

func told(_ list: EKCalendar) -> Fields {
	let color = NSColor(cgColor: list.cgColor)?.usingColorSpace(.sRGB)
	let part = { (value: CGFloat?) in Int(((value ?? 0.5) * 255).rounded()) }
	return [
		"id": list.calendarIdentifier,
		"name": list.title,
		"color": String(
			format: "#%02x%02x%02x", part(color?.redComponent), part(color?.greenComponent), part(color?.blueComponent)),
		"writable": list.allowsContentModifications,
	]
}

func listOf(_ id: String) throws -> EKCalendar {
	guard let list = store.calendar(withIdentifier: id) else { throw Refusal(text: "that list is gone") }
	return list
}

func reminderOf(_ params: Fields) throws -> EKReminder {
	guard let id = params["id"] as? String, let found = store.calendarItem(withIdentifier: id) as? EKReminder else {
		throw Refusal(text: "that reminder is gone")
	}
	return found
}

/// What `params` names is changed, the rest stays.
func apply(_ params: Fields, to reminder: EKReminder) throws {
	if let title = params["title"] as? String { reminder.title = title }
	if let notes = params["notes"] as? String { reminder.notes = notes.isEmpty ? nil : notes }
	if let list = params["list"] as? String { reminder.calendar = try listOf(list) }
	if let due = params["due"] { try setDue(reminder, due as? String) }
	if let done = params["done"] as? Bool { reminder.isCompleted = done }
}

/// Every list, what is open in them and what was ticked off today.
func read(_ answer: @escaping (Fields) -> Void) {
	let today = Calendar.current.startOfDay(for: Date())
	let open = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
	let done = store.predicateForCompletedReminders(
		withCompletionDateStarting: today, ending: Date(timeIntervalSinceNow: 86_400), calendars: nil)
	store.fetchReminders(matching: open) { found in
		let first = (found ?? []).map(told)
		store.fetchReminders(matching: done) { found in
			let all = first + (found ?? []).map(told)
			DispatchQueue.main.async {
				answer([
					"access": access(),
					"lists": store.calendars(for: .reminder).map(told),
					"usual": store.defaultCalendarForNewReminders()?.calendarIdentifier ?? NSNull(),
					"reminders": all,
				])
			}
		}
	}
}

func handle(_ method: String, _ params: Fields, _ answer: @escaping (Any) -> Void) throws {
	if method == "read", access() != "allowed" {
		return answer(["access": access(), "lists": [], "usual": NSNull(), "reminders": []])
	}
	// The one that puts the question on the screen, and only the first time.
	if method == "ask" {
		return store.requestFullAccessToReminders { _, _ in DispatchQueue.main.async { answer(access()) } }
	}
	guard access() == "allowed" else { throw Refusal(text: "Reminders isn't allowed on this Mac") }
	switch method {
	case "read":
		read(answer)
	case "add":
		let reminder = EKReminder(eventStore: store)
		reminder.calendar = store.defaultCalendarForNewReminders()
		try apply(params, to: reminder)
		try store.save(reminder, commit: true)
		answer(told(reminder))
	case "change":
		let reminder = try reminderOf(params)
		try apply(params, to: reminder)
		try store.save(reminder, commit: true)
		answer(told(reminder))
	default:
		throw Refusal(text: "no \(method)")
	}
}

NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: store, queue: .main) { _ in
	say(["event": "changed"])
}

Thread.detachNewThread {
	while let line = readLine() {
		guard let request = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? Fields,
			let id = request["id"] as? Int, let method = request["method"] as? String
		else { continue }
		DispatchQueue.main.async {
			do {
				try handle(method, request["params"] as? Fields ?? [:]) { say(["id": id, "result": $0]) }
			} catch {
				say(["id": id, "error": (error as? Refusal)?.text ?? error.localizedDescription])
			}
		}
	}
	exit(0)
}
RunLoop.main.run()
