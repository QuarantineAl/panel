# Changelog

## 0.2.1

- Fixed: the page answered "431" to someone whose browser holds many login cookies of other apps on the same domain.

## 0.2.0

- Livelier: the map draws itself when the page opens, and a soft wave passes over it each time the server reports.
- A component that fails or recovers shows a ripple. Choosing one lights up everything it is connected to.
- Changing between map and table moves every component to its new place; changing between light and dark spreads from the button.
- The table shows each component's icon.
- With "reduce motion" switched on in your system, none of this moves.

## 0.1.0

- The page: every server as a live map or a table, with details for each component.
- Servers join with a one-time code and can be removed on the Servers page.
- The agent: sends a server's status to every panel the server has joined, every 10 seconds.
