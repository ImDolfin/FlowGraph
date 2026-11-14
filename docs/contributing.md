# Contributing

Read the repository instructions and relevant contracts before changing behavior. Keep schema-driven rendering independent of application-specific source models, runtime policy, endpoints, and services.

- Keep each source, test, fixture, guide, and build tool in its owning directory.
- Add generic behavior tests and reference documentation alongside the feature they describe.
- Integrations test their source translation and backend behavior in their own repository, consuming an explicit package version.
- Keep tests independent of sibling source files and shared output directories. Exercise the public package boundary for consumer checks.
- Verify changes with the relevant tests and package check, and obtain independent review before handoff.
- Record verification evidence, unresolved decisions, and the next task in work records. Product documentation describes current contracts and usage.
