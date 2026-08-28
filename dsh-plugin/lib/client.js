/* DeepSeek Harness client module. The web loader consumes this explicit
 * __ModuleLoader__.load envelope, matching bundled DSH client modules. */
window.__ModuleLoader__.load({
  id: "apiswitch-deepseek-harness-dsh",
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;
    const { jsx } = require("react/jsx-runtime");

    const name = "apiswitch-deepseek-harness-dsh";
    // The settings shell exposes the slots we consume; no settings service is
    // needed because the embedded APISwitch UI talks to its own gateway.
    const inject = ["slots", "locale"];
    const zh = {
      nav: "APISwitch",
      title: "APISwitch 配置",
      description: "在 DeepSeek Harness 内管理供应商、模型、路由、辅助模型和日志。",
      open: "在新标签页打开",
      unavailable: "APISwitch 网关尚未启动，请先启动 APISwitch 插件。"
    };

    function ConfigSection() {
      const src = "http://127.0.0.1:8080/ui/";
      return jsx("div", { style: styles.root, children: [
        jsx("div", { style: styles.toolbar, children: [
          jsx("div", { children: [
            jsx("h2", { style: styles.title, children: zh.title }),
            jsx("p", { style: styles.description, children: zh.description })
          ] }),
          jsx("button", {
            type: "button",
            onClick: () => window.open(src, "_blank", "noopener,noreferrer"),
            style: styles.button,
            children: zh.open
          })
        ] }),
        jsx("iframe", {
          title: zh.title,
          src,
          style: styles.frame,
          referrerPolicy: "no-referrer",
          loading: "eager"
        })
      ] });
    }

    const styles = {
      root: { display: "flex", flexDirection: "column", height: "100%", minHeight: "620px", gap: "12px" },
      toolbar: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", padding: "4px 2px" },
      title: { margin: 0, fontSize: "18px", fontWeight: 650 },
      description: { margin: "4px 0 0", color: "var(--ds-color-text-secondary, #667085)", fontSize: "13px" },
      frame: { border: "1px solid var(--ds-color-border, #e5e7eb)", borderRadius: "12px", width: "100%", flex: 1, minHeight: "580px", background: "#fff" },
      button: { border: 0, borderRadius: "8px", padding: "8px 14px", background: "#111827", color: "#fff", cursor: "pointer" }
    };

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register("settings.apiswitch", { zh, en: zh }), "apiswitch settings copy");
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "apiswitch",
        order: 35,
        label: () => "APISwitch",
        locale: "settings.apiswitch"
      }, ConfigSection));
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
