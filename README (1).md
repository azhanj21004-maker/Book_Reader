# Book Reader

A browser app that opens PDF, EPUB and DOCX files and shows them as a book.

## Features

- Upload with a button or drag and drop
- Two-page spread on wide screens, single page on phones
- Page turning with buttons, arrow keys, swipe and a slider
- Day and night modes
- Text size controls and chapter list for EPUB and DOCX (chapter list needs headings)
- Remembers your mode and reading position in the browser
- Files are read on your device and are not uploaded to a server

## Tech stack

- HTML, CSS and JavaScript (no build step)
- [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 for PDF
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 for EPUB
- [Mammoth.js](https://github.com/mwilliamson/mammoth.js) 1.6.0 for DOCX

## Getting started

1. Keep `index.html`, `style.css` and `script.js` in the same folder.
2. Open `index.html` in a modern browser.
3. Click **Open file**, or try the sample book.

An internet connection is needed because the libraries load from cdnjs.

## Project structure

| File | Purpose |
|---|---|
| `index.html` | Page structure and library links |
| `style.css` | Layout, day and night colours |
| `script.js` | File reading, pagination and controls |

## How it works

1. `openFile()` checks the file type.
2. PDF pages are drawn on canvas by `drawPdf()`.
3. EPUB (`readEpub()`) and DOCX (Mammoth.js) are turned into HTML.
4. `clean()` keeps only allowed tags and attributes, since uploaded files are untrusted.
5. `layout()` splits the text into pages using CSS columns.

## Limitations

- Old `.doc` files are not supported.
- PDF text size cannot be changed.
- Night mode inverts PDF pages, including pictures.
- EPUB and DOCX lose some original styling, and links inside the book do not work.

## Possible improvements

- Bookmarks
- Search within a book
- A library of recently opened books
- Offline support
