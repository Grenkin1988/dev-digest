# API breaking-change gate

Compare the before and after of every HTTP route and shared contract in the diff
(Zod schemas in vendor/shared, route paths, methods, params, bodies, responses).

A change is BREAKING when an existing client that worked before would now fail:

- a route, method or path is removed or renamed
- a response field is removed, renamed, or its type narrowed or changed
- a request field becomes required, or its accepted values shrink
- a status code or error shape that clients branch on changes
- the meaning of an existing field changes without a new name

For each breaking change report CRITICAL with: the old signature, the new one, and
who is affected. Additive, optional changes are not breaking. If the diff updates
every in-repo caller but the API is also consumed externally (CI runner, plugins),
still flag it as WARNING and ask for a versioning or deprecation path.
