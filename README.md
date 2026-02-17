# Chess.com Player Explorer

A single-page dashboard to **bulk fetch** Chess.com player profiles via the public API, **filter** by rating, country, account age, and consistency, and **export** to CSV or Excel. Built with HTML, CSS, and JavaScript.

## Features

- **Bulk data**: Enter multiple usernames (one per line or comma-separated) or load players by country.
- **Filters**: Rating range (Bullet/Blitz/Rapid/Classical), country (multi-select), account age, consistency (high/low).
- **Sort & paginate**: Sort by rating, games, joined date, username, consistency; adjustable page size.
- **Search**: Filter by username.
- **Export**: Download filtered data as CSV or Excel (.xlsx).
- **Charts**: Rating distribution, account age distribution, and top countries (bar charts).

## How to run

1. Open `index.html` in a modern browser (Chrome, Firefox, Edge), or serve the folder with any static server (e.g. `npx serve .`).
2. Enter Chess.com usernames in the text area, or choose a country to load its player list.
3. Click **Fetch players**. Requests are sent serially to respect Chess.com rate limits.
4. Use filters, sort, and pagination; export or view charts as needed.

## Data source

Uses the [Chess.com Published Data API](https://www.chess.com/news/view/published-data-api). No API key required. Data is read-only and may be cached by Chess.com for up to 12–24 hours.

## Files

- `index.html` – Page structure and layout
- `styles.css` – Styling (dark theme, Outfit + JetBrains Mono)
- `app.js` – API client, filters, sorting, pagination, export, charts
