"""Unit tests for the tracking-issue merge in scripts/sync_github_meta.py.

Run:  python -m unittest discover -s tests/scripts -v
"""
import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "sync_github_meta.py"
spec = importlib.util.spec_from_file_location("sync_github_meta", SCRIPT)
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)

MS = {
    "id": "phase-9",
    "title": "Phase 9 · Example",
    "description": "An example phase.",
    "tracking": {"areas": ["area: build"], "scope": ["First item", "Second item", "Third item"]},
}


def with_scope(*scope, description="An example phase."):
    return {**MS, "description": description, "tracking": {**MS["tracking"], "scope": list(scope)}}


class MergeTrackingBody(unittest.TestCase):
    def test_first_creation(self):
        body, dropped = sync.merge_tracking_body(None, MS)
        self.assertEqual(dropped, [])
        self.assertTrue(body.startswith("<!-- tracking:phase-9 -->\n<!-- sync:start -->\n"))
        self.assertIn("- [ ] First item\n- [ ] Second item\n- [ ] Third item", body)
        self.assertIn("<!-- sync:end -->", body)
        self.assertNotIn("[x]", body)

    def test_unchanged_body_is_stable(self):
        body, _ = sync.merge_tracking_body(None, MS)
        again, dropped = sync.merge_tracking_body(body, MS)
        self.assertEqual(again, body)
        self.assertEqual(dropped, [])
        self.assertTrue(sync.same_body(body.replace("\n", "\r\n"), again))

    def test_tick_spelling_alone_is_not_a_change(self):
        body, _ = sync.merge_tracking_body(None, MS)
        on_github = body.replace("- [ ] First item", "* [X] First item").replace("\n", "\r\n")
        merged, dropped = sync.merge_tracking_body(on_github, MS)
        self.assertEqual(dropped, [])
        self.assertIn("- [x] First item", merged)
        self.assertTrue(sync.same_body(on_github, merged))
        self.assertFalse(sync.same_body(body, merged))

    def test_ticks_kept_when_description_and_other_items_change(self):
        body, _ = sync.merge_tracking_body(None, MS)
        on_github = body.replace("- [ ] First item", "- [x] First item").replace(
            "- [ ] Third item", "* [X] Third item"
        ).replace("\n", "\r\n")
        changed = with_scope("First item", "Second item, reworded", "Third item", "Fourth item",
                             description="A new description.")
        merged, dropped = sync.merge_tracking_body(on_github, changed)
        self.assertEqual(dropped, [])
        self.assertIn("A new description.", merged)
        self.assertNotIn("An example phase.", merged)
        self.assertIn("- [x] First item", merged)
        self.assertIn("- [ ] Second item, reworded", merged)
        self.assertIn("- [x] Third item", merged)
        self.assertIn("- [ ] Fourth item", merged)

    def test_notes_outside_the_markers_are_kept(self):
        body, _ = sync.merge_tracking_body(None, MS)
        on_github = "A note above.\n\n" + body + "\nA note below.\n- [x] my own checklist line\n"
        merged, dropped = sync.merge_tracking_body(on_github, with_scope("First item", "Other"))
        self.assertEqual(dropped, [])
        self.assertIn("A note above.", merged)
        self.assertIn("A note below.", merged)
        self.assertIn("- [x] my own checklist line", merged)
        self.assertTrue(merged.startswith("<!-- tracking:phase-9 -->\n"))
        self.assertEqual(merged.count("<!-- tracking:phase-9 -->"), 1)
        self.assertEqual(merged.count("<!-- sync:start -->"), 1)
        # and the result is stable
        self.assertEqual(sync.merge_tracking_body(merged, with_scope("First item", "Other"))[0], merged)

    def test_reworded_ticked_item_is_reported(self):
        body, _ = sync.merge_tracking_body(None, MS)
        on_github = body.replace("- [ ] Second item", "- [x] Second item")
        merged, dropped = sync.merge_tracking_body(on_github, with_scope("First item", "Second item, reworded"))
        self.assertEqual(dropped, ["Second item"])
        self.assertIn("- [ ] Second item, reworded", merged)

    def test_body_without_markers_is_migrated_without_losing_ticks(self):
        old = (
            "An example phase.\r\n\r\n## Scope\r\n\r\n- [x] First item\r\n- [ ] Second item\r\n"
            "- [X] Third item\r\n\r\nPull requests for this phase link here with `Closes #N` or `Part of #N`.\r\n"
            "\r\nDecided on a call: do the third item first.\r\n"
        )
        merged, dropped = sync.merge_tracking_body(old, MS)
        self.assertEqual(dropped, [])
        self.assertIn("- [x] First item", merged)
        self.assertIn("- [ ] Second item", merged)
        self.assertIn("- [x] Third item", merged)
        self.assertIn("Decided on a call: do the third item first.", merged)
        self.assertEqual(merged.count("## Scope"), 1)
        self.assertEqual(merged.count("An example phase."), 1)
        self.assertEqual(merged.count("link here with"), 1)
        self.assertEqual(sync.merge_tracking_body(merged, MS)[0], merged)


    def test_migration_keeps_checkbox_lines_that_are_not_scope_items(self):
        old = (
            "An example phase.\n\n## Scope\n\n- [x] First item\n- [ ] Second item\n- [ ] Third item\n\n"
            "My own list:\n- [x] call the designer\n- [ ] order stickers\n"
        )
        merged, dropped = sync.merge_tracking_body(old, MS)
        self.assertEqual(dropped, [])
        self.assertIn("- [x] First item", merged)
        self.assertIn("- [x] call the designer", merged)
        self.assertIn("- [ ] order stickers", merged)
        after = merged.split("<!-- sync:end -->")[1]
        self.assertIn("call the designer", after)
        self.assertNotIn("First item", after)
        self.assertEqual(sync.merge_tracking_body(merged, MS)[0], merged)

    def test_one_marker_missing_is_refused(self):
        body, _ = sync.merge_tracking_body(None, MS)
        for damaged in (body.replace("<!-- sync:end -->", ""), body.replace("<!-- sync:start -->", "")):
            with self.assertRaises(sync.MalformedMarkers):
                sync.merge_tracking_body(damaged + "\n- [x] my own line\n", MS)

    def test_reversed_or_repeated_markers_are_refused(self):
        body, _ = sync.merge_tracking_body(None, MS)
        reversed_ = body.replace("<!-- sync:start -->", "@").replace("<!-- sync:end -->", "<!-- sync:start -->").replace("@", "<!-- sync:end -->")
        with self.assertRaises(sync.MalformedMarkers):
            sync.merge_tracking_body(reversed_, MS)
        with self.assertRaises(sync.MalformedMarkers):
            sync.merge_tracking_body(body + "\n<!-- sync:start -->\n", MS)


class ValidateMeta(unittest.TestCase):
    def test_good_meta_has_no_problems(self):
        self.assertEqual(sync.validate_meta({"milestones": [MS]}), [])

    def test_duplicate_scope_items_are_rejected(self):
        problems = sync.validate_meta({"milestones": [with_scope("Same  item", "Other", "Same item")]})
        self.assertEqual(len(problems), 1)
        self.assertIn("appears twice", problems[0])
        self.assertIn("Phase 9", problems[0])

    def test_multi_line_scope_items_are_rejected(self):
        problems = sync.validate_meta({"milestones": [with_scope("One line", "Two\nlines")]})
        self.assertEqual(len(problems), 1)
        self.assertIn("spans several lines", problems[0])

    def test_missing_or_duplicate_ids_are_rejected(self):
        self.assertEqual(len(sync.validate_meta({"milestones": [MS, dict(MS)]})), 1)
        self.assertEqual(len(sync.validate_meta({"milestones": [{k: v for k, v in MS.items() if k != "id"}]})), 1)


class FindTrackingIssue(unittest.TestCase):
    def test_marker_wins_over_title(self):
        issues = [
            {"number": 1, "title": "Tracking: Phase 9 · Example", "body": "<!-- tracking:other -->"},
            {"number": 2, "title": "Renamed by hand", "body": "x\n<!-- tracking:phase-9 -->\ny"},
        ]
        self.assertEqual(sync.find_tracking_issue(issues, MS)["number"], 2)

    def test_title_fallback_for_issues_without_a_marker(self):
        issues = [{"number": 3, "title": "Tracking: Phase 9 · Example", "body": "old body"}]
        self.assertEqual(sync.find_tracking_issue(issues, MS)["number"], 3)
        renamed = {**MS, "title": "Phase 9 · New name", "renamed_from": "Phase 9 · Example"}
        self.assertEqual(sync.find_tracking_issue(issues, renamed)["number"], 3)
        self.assertIsNone(sync.find_tracking_issue(issues, {**MS, "title": "Unrelated"}))


if __name__ == "__main__":
    unittest.main()
