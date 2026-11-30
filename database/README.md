# Booking database

This folder contains the database migration for the Nellies Studio booking test.

The migration creates:
- class templates and dated class sessions
- bookings with a secure cancellation token
- waitlist entries with expiring offers
- capacity-safe booking functions
- first-source and booking-source attribution fields
- admin-only access for nelliesstudiolanta@gmail.com
- message history for group emails

No secrets belong in GitHub. The Supabase project URL and publishable key are configured only after the project is connected. Service-role keys must remain in server-side environment variables.

Email delivery, Google Calendar sync, and automatic waitlist offers will be handled by server-side functions in the next migration.
