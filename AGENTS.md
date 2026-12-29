When writing tests, prefer creating them (or enhancing existing ones) in test/samples. If a test only succeeds in one parser but not the other, you can use skipParsers and snapshotParsers options in a config.json file in a sample to restrict for which parsers to run the test.

The tests in `test/conformance` check large numbers of generated inputs and compare the failures with the lists in `test/conformance/known-failures`. If you fix a bug and the failure disappears from the list, or you add new inputs, run `pnpm test -u` to update them. Don't add failures to the lists to make a change pass.
