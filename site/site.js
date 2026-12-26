// Mounts the Parcelle Fiable assistant inside the page. Loaded by index.html with
//   <script type="module" src="site.js"></script>
// Adapted from the agentify-website template (Apache-2.0). Parcelle Fiable additions:
// - the page's own dialog before sceller_dossier (the only irreversible action);
// - every consent card answer is written to the page's consent log;
// - after the visitor's yes on a partner's consent card and before the runtime contacts it,
//   its signed identity card (/.well-known/agent-facts.json, Ed25519, key from
//   config/partners.json) is checked: the card gets a green or red badge, and an unverified
//   partner needs a second, explicit confirmation (the runtime is unchanged);
// - the code guard (js/partner-guard.js) reads the runtime trace: a partner reply that
//   tries to manipulate the assistant becomes finding PS-SEC-01 and turns the light red;
// - the title number from the page's private field travels only as sly_data
//   (titre_foncier_no), and any title number typed in the chat is masked before sending.
import { App, badgeIdentite, ouvrirDialogue } from "./js/app.js";
import { PARTENAIRES } from "./js/partners.config.js";
import { partnerTextFromTrace } from "./js/partner-guard.js";
import { redactTitreNumbers } from "./engine/llm-guard.js";
import { MOTS } from "./js/i18n.js";
import { LangueConseiller } from "./js/conseiller-langue.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "Bonjour. Décrivez le papier de terrain qu'on vous propose (type, date, qui l'a signé, comment payer). Le code le vérifie avec le droit malien ; je vous explique, j'organise le débat et, avec votre accord, je consulte les sites partenaires de DÉMO. Ne tapez jamais le numéro du titre ici : utilisez le champ privé de la page.";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {
    sceller_dossier: {
      title: "Sceller ce dossier ?",
      sentence: "Le dossier sera figé avec son verdict, ses constats, le débat et vos accords, dans un reçu horodaté (SHA-256). Vous ne pourrez plus le modifier.",
      confirm: "Sceller le dossier",
      decline: "Ne pas sceller",
    },
  };

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const siteBase = new URL("./", import.meta.url).href;
    AssistantMount.showStatus("chargement");
    // La langue de la page s'applique aussi à la ligne d'état et au panneau du conseiller.
    App.page.onLangue((lang) => {
      AssistantMount.showStatus(AssistantMount.status);
      AssistantMount.language?.setLangue(lang);
      document.querySelector("#agent-app #ns-msgs[role=region]")?.setAttribute("aria-label", MOTS[lang === "en" ? "en" : "fr"].conversation);
    });
    // Si le runtime ne répond pas, un seul état final, sans message qui traîne.
    const timer = setTimeout(() => {
      if (AssistantMount.status === "chargement") AssistantMount.showStatus("echec");
    }, 15000);
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.attachGuards(booted.engine, booted.trace);
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      clearTimeout(timer);
      AssistantMount.showStatus(needsKey ? "cle" : "connecte");
      if (!needsKey) {
        AssistantMount.greet();
      }
      AssistantMount.translatePanel(needsKey);
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      clearTimeout(timer);
      AssistantMount.showStatus("echec");
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Write the status line in the page's language: loading, needs a key, connected or
   * failed. One state at a time, so no stale "loading" text stays on screen.
   *
   * :param state: "chargement", "cle", "connecte" or "echec".
   */
  static showStatus(state) {
    AssistantMount.status = state;
    const el = document.querySelector("#assistant-status");
    if (el) {
      el.textContent = MOTS[App.page.lang].statut_conseiller[state] || "";
      el.dataset.etat = state;
    }
  }

  /**
   * Keep the runtime's panel in the page's language (js/conseiller-langue.js). The
   * runtime itself is not changed.
   *
   * :param needsKey: True when the chat still needs the visitor's key.
   */
  static translatePanel(needsKey) {
    const root = document.querySelector("#agent-app");
    if (!root) {
      return;
    }
    const first = root.querySelector("#ns-msgs .ns-msg.bot");
    const description = first ? String(first.textContent).split("\n\n")[0] : "";
    AssistantMount.language = new LangueConseiller(root, {
      lang: App.page.lang,
      besoinCle: needsKey,
      description: description,
      salutationFr: AssistantMount.GREETING,
      nomsEn: Object.fromEntries(PARTENAIRES.filter((p) => p.libelle && p.libelle_en).map((p) => [p.libelle, p.libelle_en])),
    });
    AssistantMount.language.demarrer();
    // The conversation scrolls: a keyboard user must be able to reach it (axe:
    // scrollable-region-focusable). The runtime's element keeps its id.
    const msgs = root.querySelector("#ns-msgs");
    if (msgs && !msgs.hasAttribute("tabindex")) {
      msgs.tabIndex = 0;
      msgs.setAttribute("role", "region");
      msgs.setAttribute("aria-label", MOTS[App.page.lang === "en" ? "en" : "fr"].conversation);
    }
  }

  /**
   * Parcelle Fiable's code guards around the runtime.
   *
   * :param engine: The runtime's engine.
   * :param trace: The runtime's trace bus.
   */
  static attachGuards(engine, trace) {
    const ownHost = location.host;
    // 1. Partner replies are data. The code screens each one it sees in the trace.
    trace?.addEventListener("event", (event) => {
      const found = partnerTextFromTrace(event.detail, ownHost);
      if (found) {
        App.page.noterReponsePartenaire(found.origin, found.text);
      }
    });
    // 2. The title number goes only as private sly_data, never in a prompt.
    const keepTitle = () => {
      if (App.page.titrePrive) {
        engine.slyData.titre_foncier_no = App.page.titrePrive;
      } else {
        delete engine.slyData.titre_foncier_no;
      }
    };
    App.page.onTitre(keepTitle);
    keepTitle();
    const resetHistory = engine.resetHistory.bind(engine);
    engine.resetHistory = () => {
      resetHistory();
      keepTitle();
    };
    // 3. A title number typed in the chat by mistake is masked before it is sent.
    const runTurn = engine.runTurn.bind(engine);
    engine.runTurn = (userText, options) => runTurn(typeof userText === "string" ? redactTitreNumbers(userText) : userText, options);
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    let decision = await answer;
    // The partner's signed identity card is checked right AFTER the visitor's yes and BEFORE
    // the runtime contacts it: nothing reaches a partner before the visitor is asked (§3.2),
    // and a "no" sends it nothing at all, not even this public GET. An origin that is not a
    // partner gets no badge.
    let identite = null;
    if (decision !== "decline") {
      try {
        identite = await App.page.verifierIdentite(info?.peerOrigin);
      } catch {
        identite = null;
      }
      AssistantMount.badgeOnConsentCard(identite);
    }
    // Unverified identity: never blocked silently, but a second, explicit confirmation.
    if (identite && !identite.verifiee && decision !== "decline") {
      decision = (await AssistantMount.confirmUnverified(info, identite)) ? decision : "decline";
    }
    // The page keeps its own consent log, sealed later in the receipt.
    App.page.noterConsentement({
      origine: info?.peerOrigin,
      libelle: info?.peerLabel,
      but: info?.requestText,
      decision: decision,
      canal: "assistant",
      identite: identite?.statut,
    });
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Put the identity badge (green or red, details on click) in the newest consent card.
   *
   * :param identite: verifierFiche()'s result, or null for an origin that is not a partner.
   */
  static badgeOnConsentCard(identite) {
    if (!identite) {
      return;
    }
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    if (!card) {
      return;
    }
    const badge = badgeIdentite(document, identite, App.page.lang);
    const title = card.querySelector(".ns-consent-title");
    if (title && title.after) {
      title.after(badge);
    } else {
      card.prepend(badge);
    }
    App.page?.dom?.sons?.jouer(identite.verifiee ? "verifier" : "rouge");
  }

  /**
   * Second confirmation for a partner whose identity is not verified: the page's dialog,
   * with the red badge, a box to tick and « Contact anyway ».
   *
   * :return: true only when the visitor ticked the box and confirmed.
   */
  static async confirmUnverified(info, identite) {
    const L = App.page.lang;
    const M = MOTS[L];
    return ouvrirDialogue(document, {
      titre: M.carte_titre(info?.peerLabel || info?.peerOrigin || ""),
      phrase: M.carte_phrase,
      avant: badgeIdentite(document, identite, L),
      alerte: M.id_alerte,
      confirmation: M.id_confirmer,
      details: { [M.carte_origine]: String(info?.peerOrigin || "") },
      oui: M.id_contacter_quand_meme,
      non: M.refuser,
      classe: "carte-accord carte-renforcee",
    });
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    if (action === "sceller_dossier") {
      const check = App.page.verifierScellage();
      if (!check.ok) {
        return { refusal: check.reason };
      }
      return check.details;
    }
    return {};
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Détails techniques";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
// The runtime (about 450 KB of modules) boots once the page has loaded and the phone is
// idle, so the form and the code's verdict (no AI) answer first on a slow phone.
if (typeof window !== "undefined") {
  const bootWhenIdle = () => {
    const go = () => AssistantMount.start();
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(go, { timeout: 2000 });
    else window.setTimeout(go, 200);
  };
  if (document.readyState === "complete") bootWhenIdle();
  else window.addEventListener("load", bootWhenIdle, { once: true });
}
