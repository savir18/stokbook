<img src="design/icon.svg" width="72" alt="">

# Stokbook

A Windows app for your Indian shares and fixed deposits, run from your own Microsoft Access or Excel files. Free, and everything stays on your computer.

![Holdings](docs/holdings.png)

## What it does

- **Reads your files.** One holds the shares you own, the other their prices. Each can be Access (`.accdb`, `.mdb`), Excel (`.xlsx`, `.xlsm`) or CSV. It reads them again whenever they change.
- **Writes back.** Add a buy or a sale in the app and it goes into your list. It keeps a copy of the file first.
- **Watches prices.** Stop-losses (at a price, a percentage below cost, or trailing) and targets to sell or buy more, as Windows notifications.
- **Draws charts.** Line, area, candles, Heikin-Ashi, bars and "against my cost", with your buys, sells, targets and stop-loss marked. Moving averages, Bollinger bands, SuperTrend, RSI and MACD.
- **Shows the whole picture.** Worth over time against the same money in the Nifty 50, yearly return (XIRR), volatility, deepest fall, beta, and stocks compared.
- **Works out the tax.** Capital gains by Indian rules: oldest shares first, short and long term, the ₹1.25 lakh exemption, losses carried forward for 8 years, cess, unused basic exemption, and gains by period. The year's sales download as a CSV.
- **Checks your list** for splits and bonuses you haven't entered, and lists dividends you should have received.
- **Keeps fixed deposits,** with maturity amounts, renewals, interest by tax year and the TDS limit.
- **Reminds you** of tax dates, deposits maturing, shares turning long-term and dates of your own.
- **Locks** with a username and password.

![Charts](docs/charts.png)

## Install

Download `Stokbook-Setup` from Releases and run it. Windows may warn that the publisher is unknown, because the app isn't signed: choose **More info → Run anyway**, or build it yourself.

On first start, make a login and pick your two files. No files yet? The app can make empty Excel ones.

## Your files

Column names are recognised in most forms, and you can set them by hand.

| Shares you own | |
| --- | --- |
| Needed | stock, quantity, price paid (or the total) |
| Worth having | date (tax needs it), buy or sell, charges |

| Prices | |
| --- | --- |
| Needed | stock, price |
| Worth having | previous close or change %, open, high, low, volume, date or time |

A price file can also hold a history: rows of stock, date and price, or one column per stock.

**Access:** reading works without Access installed, even while the database is open. Writing uses Microsoft's own engine, which comes with Access. Give your trades table an AutoNumber field so the app can delete the right record. Queries and linked tables can't be read, only tables.

**Excel:** the app sees what was last *saved*. To add a trade from the app, close the workbook in Excel first.

## Privacy

Stokbook has no account, server or tracking. It goes online for one thing: past prices for charts, from Yahoo Finance, sending only the stock's symbol. You can turn that off in Settings.

Your data is in `%APPDATA%\Stokbook` and in your own two files. The login guards the app's window; it doesn't encrypt your files. **Forgotten password:** quit the app, delete `login.json` in that folder, and start again. Nothing else is lost.

## Not advice

The tax is an estimate for a resident individual with listed shares on which STT was paid. The rules were checked in December 2026. It doesn't cover F&O, mutual funds, or shares bought before February 2018 at their January 2018 value. Check it with your broker's report or a CA before you file. Nothing here is a suggestion to buy or sell.

## Work on it

Needs Node 22.17 or newer.

```
npm install
npm start            # build and open the app
npm run sample       # make two invented Excel files in ./sample
npm test             # unit tests
npm run e2e          # the whole app in a browser (needs: npx playwright install chromium)
npm run dist         # the Windows installer, in ./dist
```

Tax and matching rules are in `src/lib/stocks.ts`, deposits in `fd.ts`, dates in `dates.ts`, the analysis in `engine.ts`, and file reading and writing in `src/lib/server/`. To release, push a tag such as `v1.0.0`: GitHub builds the installer and attaches it.

[MIT licence](LICENSE) · [What it's built with](NOTICE.md)
