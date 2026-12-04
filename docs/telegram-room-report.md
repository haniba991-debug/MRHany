# Telegram room inspection report

Use the bot's private chat.

1. Send `/batch rooms`. To set a custom cover title, use `/batch rooms My inspection`.
2. Send a room and item, for example `/room 708 | الدولاب`.
3. Send that section's photos. Put each short observation in the caption before sending, or leave it blank for editing in Word. Wait for receipts before changing the room or item.
4. Repeat steps 2–3. Send `/finish` to receive a single DOCX.

The first page is a cover. The report groups photographs by room and item, with up to four photographs per A4 page, editable notes under the pictures, and document order based on the incoming Telegram message IDs. It uses the photos and captions supplied by the user without AI analysis or data from earlier reports. Telegram caption edits after receipt do not change the captured note.

The batch can hold up to 500 photos or 18 MiB of optimized photo data, whichever comes first. If the bot reaches the size limit, export the accepted photos first, then use a new batch for those not accepted. Batches stay in memory and can be lost if the service restarts; export promptly. An export or upload failure does not intentionally clear the batch, so retry `/finish`. The usual `/batch` and `/batch photos` flows are unchanged.

## Offline verification

Run `node --import tsx scripts/room-inspection-smoke.ts /tmp/room-report-qa` with the project dependencies installed. The test uses synthetic photographs and mock Telegram transport. It does not use Telegram or Gemini credentials.
