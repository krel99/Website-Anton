# Anton Musil: post archive

A searchable, filterable archive of [@BlkoJa](https://x.com/BlkoJa) posts. Static files, no build step.

Run it locally (opening `index.html` directly does not work, because the page fetches its data):

```bash
python3 -m http.server 8000
```

## Adding a post

Add an entry to `data/posts.json`:

```json
{
  "url": "https://x.com/BlkoJa/status/1234567890",
  "date": "2026-11-18",
  "text": "Full text of the post",
  "category": ["migration", "economy"],
  "source": "government",
  "regions": ["DE"]
}
```

- `url` is what the official X embed is built from.
- `text` is required for search: the page cannot read text inside an X embed. It is also shown when the embed is blocked or the post is deleted.
- `category`, `source` and `regions` must use ids from `data/tags.json`. Unknown ids are reported in the browser console.
- Domestic/international is worked out from `regions`: `CZ` is domestic, anything else international, and a post can be both.
- Year and quarter come from `date`.
- Post length is counted from `text`, so send it in full. Posts under 150 characters are hidden until the visitor moves the slider; the default and maximum are `LENGTH_DEFAULT` and `LENGTH_MAX` at the top of `app.js`.

Entries with `"sample": true` are placeholders, not real posts. Delete them before launch.

## Changing tags

Edit `data/tags.json`; the filters follow it. `label` is the visible Czech text, `id` is what posts refer to. A region with `members` is a group: choosing it also finds posts tagged with any member country.
