# Security notes

## A client acts only as themself

Client routes (`/api/v1/me/...`) take the client from the verified session's `client` claim and nowhere
else; no body or path names a client there. A staff token is refused on them, and a client token on
every staff route.

## What the page of a gym shows

`GET /public/v1/gyms/{slug}/week` asks for no session. It answers only for a gym whose page is on, asked of
Organization each time, with the next seven days: activity, branch and time. It never carries who leads a class
or how many places are left. A page that is off and a code nobody has answer alike. The limit per address
(`PUBLIC_READS_PER_SOURCE_HOUR`) is in memory, per instance, and believes only `TRUSTED_PROXIES`.

## No address is kept

A cancellation notice row records only that a booking was cancelled and must be emailed. The address
and name are read from People (C35) when the email is built, put on the delivery request, and dropped.

## Peers fail closed where it matters

A booking needs Billing's answer (C33); without it the booking is refused, never assumed. Names on
lists are decoration: without People or Organization they show as null.
