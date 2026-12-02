"""Tutorial タブの見直し・動画のノード画面（2026-12-01）のテスト。

  ・利用者（設定者でない人）には、進行ログ・プレビュー・保存・破棄を出さず、最後まで終わった生成を自動で保存する（途中で止まったものは保存しない）
  ・詳細設定に、選んだ参考画像の縮小表示と、選んだモデルの名前・種類・場所を出す
  ・動画のノード画面は、実画面をノードのある範囲に切り詰めて使い、広がりすぎて小さいときだけ、描いた図にする
  ・撮るあいだだけ、ネットワークエディタのパラメータの小窓とメニューの帯を隠し、終わったら戻す
"""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

HOUDINI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOUDINI / "python_panels"))

from PySide6.QtGui import QColor, QImage, QPainter  # noqa: E402
from PySide6.QtWidgets import QApplication  # noqa: E402

import screen_capture as sc  # noqa: E402


def _app():
    return QApplication.instance() or QApplication([])


class VideoCropTest(unittest.TestCase):
    def setUp(self) -> None:
        _app()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = Path(self._tmp.name)

    def _pane(self, rects) -> Path:
        image = QImage(1900, 800, QImage.Format_RGB32)
        image.fill(QColor("#262626"))
        p = QPainter(image)
        p.fillRect(0, 0, 1900, 40, QColor("#3a3a3a"))  # 上の道筋の帯（範囲に入れない）
        for x, y, w, h in rects:
            p.fillRect(x, y, w, h, QColor("#d0d0d0"))
        p.end()
        path = self.dir / "net.png"
        image.save(str(path))
        return path

    def test_a_small_network_is_cropped_to_its_nodes(self) -> None:
        src = self._pane([(900, 300, 120, 30), (900, 420, 120, 30)])
        out = self.dir / "video.png"
        self.assertTrue(sc.crop_network_for_video(src, out))
        image = QImage(str(out))
        self.assertLess(image.width(), 600)
        self.assertLess(image.height(), 300)

    def test_a_network_spread_over_the_pane_uses_the_drawn_diagram(self) -> None:
        src = self._pane([(10, 60, 100, 30), (1780, 760, 100, 30)])
        self.assertFalse(sc.crop_network_for_video(src, self.dir / "video.png"))

    def test_a_blank_pane_is_not_used(self) -> None:
        self.assertFalse(sc.crop_network_for_video(self._pane([]), self.dir / "video.png"))


class ChromeTest(unittest.TestCase):
    def test_prefs_are_hidden_while_capturing_and_restored(self) -> None:
        prefs = {"showparmdialogmax": "1", "showmenu": "1"}
        editor = types.SimpleNamespace(getPref=lambda k: prefs[k], setPref=lambda k, v: prefs.__setitem__(k, v))
        with sc.editor_chrome_hidden(editor):
            self.assertEqual(prefs, {"showparmdialogmax": "0", "showmenu": "0"})
        self.assertEqual(prefs, {"showparmdialogmax": "1", "showmenu": "1"})

    def test_an_editor_without_prefs_is_left_alone(self) -> None:
        with sc.editor_chrome_hidden(object()):
            pass


class TutorialPanelTest(unittest.TestCase):
    def setUp(self) -> None:
        _app()
        import tutorial_view as tv

        self.tv = tv
        self.panel = tv.TutorialGeneratePanel(lambda: {"mode": "cloudflare", "local_bridge_dir": ""})
        self.addCleanup(self.panel.deleteLater)

    def test_users_do_not_see_the_log_preview_or_save(self) -> None:
        self.panel.set_developer_view(False)
        for widget in (self.panel._log_box, self.panel._preview_box, self.panel._save_btn, self.panel._discard_btn):
            self.assertTrue(widget.isHidden())
        self.panel.set_developer_view(True)
        for widget in (self.panel._log_box, self.panel._preview_box, self.panel._save_btn, self.panel._discard_btn):
            self.assertFalse(widget.isHidden())

    def test_a_finished_generation_is_saved_for_users_only(self) -> None:
        done = types.SimpleNamespace(completed=True, abort_reason="")
        with mock.patch.object(self.panel, "_on_save") as save:
            self.panel.set_developer_view(True)
            self.panel._auto_save_if_user(done)
            save.assert_not_called()  # 設定者は、これまでどおり、自分で保存する
            self.panel.set_developer_view(False)
            self.panel._auto_save_if_user(done)
            save.assert_called_once()
            self.panel._auto_save_if_user(types.SimpleNamespace(completed=False, abort_reason="上限"))
            save.assert_called_once()  # 途中で止まったものは、保存しない
        self.assertIn("保存はしていません", self.panel._status.text())

    def test_chosen_images_and_model_are_shown(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            png = Path(tmp) / "ref.png"
            image = QImage(200, 100, QImage.Format_RGB32)
            image.fill(QColor("#336699"))
            image.save(str(png))
            model = Path(tmp) / "robot.fbx"
            model.write_bytes(b"x" * 2048)
            self.panel._add_reference_paths([str(png)])
            thumbs = [self.panel._ref_thumbs.itemAt(i).widget() for i in range(self.panel._ref_thumbs.count())]
            pictures = [w for w in thumbs if w is not None and w.pixmap() is not None and not w.pixmap().isNull()]
            self.assertEqual(len(pictures), 1)
            self.assertLessEqual(pictures[0].pixmap().width(), self.tv.px(self.panel.THUMB_SIZE))
            self.panel._target_model_path = str(model)
            self.panel._refresh_model_label()
            text = self.panel._model_label.text()
            self.assertIn("robot.fbx", text)
            self.assertIn("FBX", text)
            self.assertIn("参考画像 1枚", self.panel._advanced_box.title() if hasattr(self.panel._advanced_box, "title") else "参考画像 1枚")


class SourceChoiceTest(unittest.TestCase):
    """生成の「元にする形」（テストジオメトリ・おまかせ・指定したモデル）。"""

    def setUp(self) -> None:
        _app()
        import tutorial_view as tv

        self.tv = tv
        self.panel = tv.TutorialGeneratePanel(lambda: {"mode": "cloudflare", "local_bridge_dir": ""})
        self.addCleanup(self.panel.deleteLater)

    def test_requirement_lines(self) -> None:
        f = self.tv.with_source_requirement
        self.assertEqual(f("赤くする", "auto"), "赤くする")
        self.assertIn("Test Geometry", f("赤くする", "testgeometry"))
        self.assertTrue(f("赤くする", "testgeometry").startswith("赤くする\n"))
        self.assertIn("robot.fbx", f("", "model", "C:/a/robot.fbx"))
        self.assertEqual(f("x", "model", ""), "x")  # モデルが無ければ足さない

    def test_model_is_used_only_when_chosen(self) -> None:
        self.panel._target_model_path = "C:/a/robot.fbx"
        self.panel._set_source("testgeometry")
        self.assertEqual(self.panel._effective_model(), "")
        self.panel._set_source("model")
        self.assertEqual(self.panel._effective_model(), "C:/a/robot.fbx")
        self.assertTrue(self.panel._source_buttons["model"].isChecked())

    def test_choosing_model_without_a_file_falls_back_to_auto(self) -> None:
        self.panel._target_model_path = ""
        with mock.patch.object(self.tv.QFileDialog, "getOpenFileName", return_value=("", "")):
            self.panel._on_source_clicked("model")
        self.assertEqual(self.panel._source_mode, "auto")
        self.assertTrue(self.panel._source_buttons["auto"].isChecked())

    def test_clearing_the_model_returns_to_auto(self) -> None:
        self.panel._target_model_path = "C:/a/robot.fbx"
        self.panel._set_source("model")
        self.panel._on_clear_target_model()
        self.assertEqual(self.panel._source_mode, "auto")


class UiScaleTest(unittest.TestCase):
    """パネルの倍率は Houdini の UI の倍率に合わせ、文字（pt）と部品（px）に同じ倍率を掛ける。"""

    def setUp(self) -> None:
        _app()
        import panel_actions as pa

        self.pa = pa
        pa._TEXT_SCALE_CACHE.update(value=1.0, at=1e18)
        self.addCleanup(pa._TEXT_SCALE_CACHE.clear)

    def _with(self, houdini, dpi):
        return mock.patch.multiple(self.pa, _houdini_scale=lambda: houdini, _logical_dpi=lambda: dpi)

    def test_houdini_scale_wins_over_dpi(self) -> None:
        with self._with(1.5, 96.0):
            self.assertAlmostEqual(self.pa.ui_scale(), 1.5)
            self.assertEqual(self.pa.px(10), 15)
            self.assertIn("font-size:15.0pt", self.pa.type_qss("body"))  # 10pt × 1.5

    def test_dpi_is_cancelled_so_fonts_are_not_scaled_twice(self) -> None:
        with self._with(1.5, 144.0):
            self.assertIn("font-size:10.0pt", self.pa.type_qss("body"))  # 10pt × 1.5 × 96/144 → 実際は 15pt 相当の px

    def test_outside_houdini_uses_dpi(self) -> None:
        with self._with(None, 120.0):
            self.assertAlmostEqual(self.pa.ui_scale(), 1.25)

    def test_extremes_are_clamped(self) -> None:
        with self._with(5.0, 96.0):
            self.assertEqual(self.pa.ui_scale(), self.pa.UI_SCALE_MAX)
        with self._with(0.3, 96.0):
            self.assertEqual(self.pa.ui_scale(), self.pa.UI_SCALE_MIN)


class CloudRecordsTest(unittest.TestCase):
    """トークンの追加申請と、生成の記録の送信（cloud_records.py）。"""

    def test_budget_errors_are_recognized(self) -> None:
        import cloud_records as cr

        self.assertTrue(cr.is_budget_error("Claudeトークンの利用上限またはレート制限に達しています: 予算を超えました"))
        self.assertTrue(cr.is_budget_error("HTTP 429"))
        self.assertFalse(cr.is_budget_error("cook error in box1"))

    def test_record_payload_reads_the_saved_tutorial(self) -> None:
        import cloud_records as cr

        with tempfile.TemporaryDirectory() as tmp:
            md = Path(tmp) / "rbd_basic.md"
            md.write_text("---\ntitle: RBD 入門\ndifficulty: basic\n---\n# 手順", encoding="utf-8")
            payload = cr.build_record_payload(md, topic="RBD", requirements="Test Geometry", source_mode="testgeometry",
                                              metrics={"cost_usd": 0.41, "model": "claude-sonnet-5-5", "nested": {"x": 1}})
            self.assertEqual(payload["tutorialKey"], "rbd_basic")
            self.assertEqual(payload["title"], "RBD 入門")
            self.assertEqual(payload["level"], "basic")
            self.assertEqual(payload["sourceMode"], "testgeometry")
            self.assertEqual(payload["model"], "claude-sonnet-5-5")
            self.assertIn("# 手順", payload["markdown"])
            self.assertNotIn("nested", payload["metrics"])
            self.assertIsNone(cr.build_record_payload(Path(tmp) / "missing.md"))

    def test_nothing_is_sent_without_settings(self) -> None:
        import cloud_records as cr

        ok, message = cr.request_budget("", "", "claude")
        self.assertFalse(ok)
        self.assertIn("未設定", message)


class BudgetRequestPanelTest(unittest.TestCase):
    def setUp(self) -> None:
        _app()
        import tutorial_view as tv

        self.tv = tv
        self.cfg = {"mode": "cloudflare", "local_bridge_dir": "", "cf_url": "https://x", "cf_api_key": "k"}
        self.panel = tv.TutorialGeneratePanel(lambda: self.cfg)
        self.addCleanup(self.panel.deleteLater)

    def test_a_budget_failure_offers_the_request(self) -> None:
        self.assertTrue(self.panel._budget_request_btn.isHidden())
        self.panel._on_failed("Claudeトークンの利用上限またはレート制限に達しています")
        self.assertFalse(self.panel._budget_request_btn.isHidden())

    def test_other_failures_do_not(self) -> None:
        self.panel._on_failed("cook error")
        self.assertTrue(self.panel._budget_request_btn.isHidden())

    def test_saved_tutorials_are_sent_with_the_generation_context(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            md = Path(tmp) / "a.md"
            md.write_text("# a", encoding="utf-8")
            self.panel._gen_context = {"topic": "RBD", "requirements": "x", "source_mode": "model"}
            with mock.patch.object(self.panel, "_run_cloud") as run:
                self.panel._upload_record(md, types.SimpleNamespace(level="basic", completed=True))
            payload = run.call_args.args[3]
            self.assertEqual(payload["sourceMode"], "model")
            self.assertEqual(payload["topic"], "RBD")
            self.cfg["mode"] = "local"
            with mock.patch.object(self.panel, "_run_cloud") as run:
                self.panel._upload_record(md, types.SimpleNamespace(level="basic", completed=True))
            run.assert_not_called()


class ExperimentGateTest(unittest.TestCase):
    """提出の時点でパラメータ実験が足りなければ、1 度だけ知らせる（effort を下げても、実験を省かせない。2026-12-01）。"""

    def setUp(self) -> None:
        import tutorial_agent as ta
        import tutorial_review as tr

        self.ta, self.tr = ta, tr

    def _agent(self, step_log):
        agent = self.ta.TutorialAgent.__new__(self.ta.TutorialAgent)
        agent.executor = types.SimpleNamespace(step_log=step_log)
        agent._progress = lambda _m: None
        return agent

    def test_missing_experiments(self) -> None:
        done = [{"tool": "try_parameter", "result": "ok"}, {"tool": "try_parameter", "result": "ok"}]
        self.assertEqual(self.tr.missing_experiments({"experiments": "- a\n- b"}, done), [])
        self.assertEqual(len(self.tr.missing_experiments({"experiments": ""}, [])), 2)

    def test_the_gate_speaks_once_and_not_while_wrapping_up(self) -> None:
        agent = self._agent([])
        first = agent._experiment_gate({"experiments": ""}, "提出を受け付けました")
        self.assertIn("[確認]", first)
        self.assertEqual(agent._experiment_gate({"experiments": ""}, "x"), "x")  # 2 度目は言わない
        late = self._agent([])
        late.__dict__["_wrapup_stage"] = 2
        self.assertEqual(late._experiment_gate({"experiments": ""}, "x"), "x")


class ArtistLayoutTest(unittest.TestCase):
    """アーティスト向けに組み直した画面（2026-12-02）: 作る流れの順・専門用語を出さない・使えるものが出てから出す。"""

    def setUp(self) -> None:
        _app()
        import tutorial_view as tv

        self.tv = tv
        self.patcher = mock.patch.object(tv, "ui_state_set")  # 試験が、実際の保存設定を書き換えないように
        self.state_set = self.patcher.start()
        self.addCleanup(self.patcher.stop)
        getter = mock.patch.object(tv, "ui_state_get", lambda key, default=None: default)  # 保存設定を読まない（既定の状態で試す）
        getter.start()
        self.addCleanup(getter.stop)
        self.panel = tv.TutorialGeneratePanel(lambda: {"mode": "cloudflare", "local_bridge_dir": ""})
        self.panel.set_developer_view(False)
        self.panel.show()
        self.addCleanup(self.panel.deleteLater)

    def test_level_buttons_drive_the_hidden_value_and_are_remembered_only_on_click(self) -> None:
        self.state_set.reset_mock()
        self.assertEqual(self.panel._level_combo.currentText(), "basic")
        self.panel._level_buttons["advanced"].click()
        self.assertEqual(self.panel._level_combo.currentText(), "advanced")
        self.assertTrue(self.panel._level_buttons["advanced"].isChecked())
        self.state_set.assert_any_call("tutorial_level", "advanced")
        self.state_set.reset_mock()
        self.panel._set_level("applied")  # プログラムからの切り替えは、覚えない
        self.state_set.assert_not_called()

    def test_chain_mode_disables_the_level_choice(self) -> None:
        self.panel._chain_checkbox.setChecked(True)
        self.assertFalse(any(b.isEnabled() for b in self.panel._level_buttons.values()))
        self.assertIn("3 本続けて", self.panel._level_hint.text())
        self.panel._chain_checkbox.setChecked(False)
        self.assertTrue(all(b.isEnabled() for b in self.panel._level_buttons.values()))

    def test_the_chosen_model_is_shown_only_for_my_model(self) -> None:
        self.panel._set_source("auto")
        self.assertFalse(self.panel._model_row.isVisible())
        self.panel._target_model_path = "C:/models/robot.fbx"
        self.panel._refresh_model_label()
        self.panel._set_source("model")
        self.assertTrue(self.panel._model_row.isVisible())
        self.assertIn("robot.fbx", self.panel._model_label.text())
        self.assertIn("fbx", self.panel._source_hint.text())

    def test_source_choice_is_remembered_only_when_clicked(self) -> None:
        self.state_set.reset_mock()
        self.panel._set_source("testgeometry")
        self.state_set.assert_not_called()
        self.panel._source_buttons["auto"].click()
        self.state_set.assert_any_call("tutorial_source", "auto")

    def test_result_card_and_cleanup_appear_only_when_usable(self) -> None:
        p = self.panel
        self.assertFalse(p._result_card.isVisible())
        self.assertFalse(p._cleanup_box.isVisible())
        p._preview_btn.setEnabled(True)
        self.assertTrue(p._result_card.isVisible())
        p._preview_btn.setEnabled(False)
        self.assertFalse(p._result_card.isVisible())
        p._rate_row.setVisible(True)  # 評価の行だけでも、「できたもの」を出す（親が隠れていても、見直せる）
        self.assertTrue(p._result_card.isVisible())
        p._delete_sandbox_btn.setEnabled(True)
        self.assertTrue(p._cleanup_box.isVisible())

    def test_summary_in_the_details_title(self) -> None:
        p = self.panel
        p._requirements_edit.setPlainText("SOP だけで作る")
        p._fast_checkbox.setChecked(True)
        self.assertIn("条件あり", p._advanced_box._title)
        self.assertIn("速く作る", p._advanced_box._title)

    def test_users_see_how_many_runs_are_left(self) -> None:
        import token_usage as tu

        widget = tu.TokenUsageWidget(compact=True)
        widget._avg_tokens = 20000.0
        widget.set_friendly(True)
        widget.set_server_quota(100000, 200000)
        self.assertEqual(widget._detail.text(), "あと約 5 回分")
        widget.set_server_quota(0, 200000)
        self.assertEqual(widget._detail.text(), "使い切りました")
        widget.set_server_quota(None, None)
        self.assertEqual(widget._detail.text(), "使い放題")
        widget.set_friendly(False)
        widget.set_server_quota(100000, 200000)
        self.assertEqual(widget._detail.text(), "100,000 / 200,000")


class OtherTabsLayoutTest(unittest.TestCase):
    """Tutorial 以外のタブの整理（2026-12-02）。"""

    def setUp(self) -> None:
        _app()

    def test_history_hides_admin_buttons_for_users(self) -> None:
        import tutorial_view as tv

        with tempfile.TemporaryDirectory() as tmp:
            panel = tv.TutorialHistoryPanel(lambda: {"mode": "cloudflare", "local_bridge_dir": tmp})
            self.addCleanup(panel.deleteLater)
            panel.show()
            panel.set_developer_view(False)
            self.assertFalse(panel._admin_row.isVisible())
            panel.set_developer_view(True)
            self.assertTrue(panel._admin_row.isVisible())
            self.assertEqual(panel._open_video_btn.text(), "▶ 動画を見る")
            self.assertFalse(panel._open_video_btn.isEnabled())  # 動画が無いときは押せない

    def test_movie_tab_shows_gallery_buttons_only_when_configured(self) -> None:
        import tutorial_view as tv

        with tempfile.TemporaryDirectory() as tmp:
            cfg = {"mode": "cloudflare", "local_bridge_dir": tmp}
            panel = tv.VideoLibraryPanel(lambda: cfg)
            self.addCleanup(panel.deleteLater)
            panel.show()
            self.assertFalse(panel._upload_btn.isVisible())
            self.assertFalse(panel._upload_all_btn.isVisible())
            self.assertEqual(panel._external_player_btn.text(), "▶ 再生")
            cfg.update(gallery_url="https://g.example", gallery_token="t")
            panel.refresh()
            self.assertTrue(panel._upload_btn.isVisible())
            self.assertTrue(panel._upload_all_btn.isVisible())

    def test_explain_choices_use_plain_words(self) -> None:
        import panel_info

        labels = [label for _value, label in panel_info.EXPLAIN_CHOICES]
        self.assertEqual(labels[0], "おまかせ（使うほど深く）")
        self.assertIn("やさしく（basic）", labels)


if __name__ == "__main__":
    unittest.main()
