(function () {
  'use strict';

  const createLaxFinderAdvisorUi = ({ onClearFilters, onOpen, onClose, onSubmit } = {}) => {
    const panel = document.querySelector('#advisor-panel');
    const content = document.querySelector('#advisor-content');
    const title = document.querySelector('#advisor-title');
    const openButtons = Array.from(document.querySelectorAll('.advisor-entry-button'));
    const closeButton = document.querySelector('#advisor-close');
    const minimizeButton = document.querySelector('#advisor-minimize');
    const form = document.querySelector('#advisor-form');
    const prompt = document.querySelector('#advisor-prompt');
    const submitButton = form?.querySelector('[type="submit"]');
    const formError = document.querySelector('#advisor-form-error');
    const exchange = document.querySelector('#advisor-exchange');
    const submittedRequest = document.querySelector('#advisor-submitted-request');
    const processing = document.querySelector('#advisor-processing');
    const response = document.querySelector('#advisor-response');
    const clarification = document.querySelector('#advisor-clarification');
    const clarificationQuestion = document.querySelector('#advisor-clarification-question');
    const clarificationOptions = document.querySelector('#advisor-clarification-options');
    const clearFiltersButton = document.querySelector('#advisor-clear-filters');
    const actionsEmpty = document.querySelector('#advisor-actions-empty');
    const actionsGroups = document.querySelector('#advisor-actions-groups');
    const exampleButtons = Array.from(document.querySelectorAll('[data-advisor-example]'));
    let lastOpenButton = openButtons[0] || null;
    let submissionSequence = 0;

    if ([panel, content, title, closeButton, minimizeButton, form, prompt, submitButton, formError,
      exchange, submittedRequest, processing, response, clarification, clarificationQuestion,
      clarificationOptions, clearFiltersButton, actionsEmpty, actionsGroups].some((node) => !node)) {
      return null;
    }

    const isOpen = () => panel.classList.contains('is-open');
    const isMinimized = () => panel.classList.contains('is-minimized');

    const updateEntryButtons = (expanded) => {
      openButtons.forEach((button) => button.setAttribute('aria-expanded', String(expanded)));
    };

    const setBusy = (busy) => {
      submitButton.disabled = busy;
      prompt.disabled = busy;
      form.setAttribute('aria-busy', String(busy));
      processing.hidden = !busy;
      processing.textContent = busy
        ? window.LaxFinderAdvisorBrowserIntegration.PROCESSING_MESSAGE
        : '';
    };

    const clearTransientOutput = () => {
      exchange.hidden = true;
      submittedRequest.textContent = '';
      response.hidden = true;
      response.textContent = '';
      clarification.hidden = true;
      clarificationQuestion.textContent = '';
      clarificationOptions.replaceChildren();
      formError.hidden = true;
      formError.textContent = '';
      setBusy(false);
    };

    const clearActions = () => {
      actionsGroups.replaceChildren();
      actionsGroups.hidden = true;
      actionsEmpty.hidden = false;
    };

    const reset = () => {
      submissionSequence += 1;
      if (typeof onClose === 'function') onClose();
      prompt.value = '';
      clearTransientOutput();
      clearActions();
      if (isOpen() && !isMinimized()) prompt.focus();
    };

    const renderActions = (actionsTaken) => {
      const groupLabels = { applied: 'Applied', changed: 'Changed', removed: 'Removed', preserved: 'Preserved' };
      const fragment = document.createDocumentFragment();
      let displayed = 0;

      Object.entries(groupLabels).forEach(([group, heading]) => {
        const items = Array.isArray(actionsTaken?.[group]) ? actionsTaken[group].filter(Boolean) : [];
        if (!items.length) return;
        const section = document.createElement('section');
        section.className = 'advisor-actions-group';
        const titleElement = document.createElement('h4');
        titleElement.textContent = heading;
        const list = document.createElement('ul');
        items.forEach((item) => {
          const listItem = document.createElement('li');
          listItem.textContent = item;
          list.appendChild(listItem);
        });
        section.append(titleElement, list);
        fragment.appendChild(section);
        displayed += items.length;
      });

      actionsGroups.replaceChildren(fragment);
      actionsGroups.hidden = displayed === 0;
      actionsEmpty.hidden = displayed !== 0;
    };

    const renderClarification = (clarificationResult) => {
      clarificationQuestion.textContent = clarificationResult.question;
      clarificationOptions.replaceChildren();
      clarificationResult.options.forEach((option) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option;
        button.addEventListener('click', () => {
          prompt.value = option;
          prompt.focus();
        });
        clarificationOptions.appendChild(button);
      });
      clarification.hidden = false;
    };

    const setMinimized = (minimized) => {
      panel.classList.toggle('is-minimized', minimized);
      content.hidden = minimized;
      minimizeButton.setAttribute('aria-expanded', String(!minimized));
      minimizeButton.setAttribute('aria-label', minimized ? 'Expand LaxFinder Advisor' : 'Minimize LaxFinder Advisor');
      minimizeButton.innerHTML = minimized ? '&#9633;' : '&minus;';
      if (!minimized) title.focus();
    };

    const open = (trigger) => {
      if (trigger) lastOpenButton = trigger;
      if (typeof onOpen === 'function') onOpen();
      panel.classList.add('is-open');
      panel.setAttribute('aria-hidden', 'false');
      updateEntryButtons(true);
      setMinimized(false);
    };

    const close = ({ restoreFocus = true } = {}) => {
      if (!isOpen()) return;
      submissionSequence += 1;
      if (typeof onClose === 'function') onClose();
      setBusy(false);
      formError.hidden = true;
      formError.textContent = '';
      panel.classList.remove('is-open', 'is-minimized');
      panel.setAttribute('aria-hidden', 'true');
      content.hidden = false;
      minimizeButton.setAttribute('aria-expanded', 'true');
      minimizeButton.setAttribute('aria-label', 'Minimize LaxFinder Advisor');
      minimizeButton.innerHTML = '&minus;';
      updateEntryButtons(false);
      if (restoreFocus && lastOpenButton && !lastOpenButton.hidden) lastOpenButton.focus();
    };

    openButtons.forEach((button) => button.addEventListener('click', () => open(button)));
    closeButton.addEventListener('click', () => close());
    minimizeButton.addEventListener('click', () => setMinimized(!isMinimized()));

    exampleButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const examplePrompt = button.dataset.advisorExample || '';
        if (typeof onClearFilters === 'function') onClearFilters();
        else reset();
        prompt.value = examplePrompt;
        formError.hidden = true;
        form.requestSubmit();
      });
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      const request = prompt.value.trim();
      if (!request) {
        formError.textContent = window.LaxFinderAdvisorBrowserIntegration.ERROR_MESSAGES.INVALID_REQUEST;
        formError.hidden = false;
        prompt.focus();
        return;
      }

      const submissionId = ++submissionSequence;
      exchange.hidden = false;
      submittedRequest.textContent = request;
      response.hidden = true;
      clarification.hidden = true;
      formError.hidden = true;
      setBusy(true);

      try {
        const result = await onSubmit(request);
        if (submissionId !== submissionSequence || result?.kind === 'superseded') return;
        setBusy(false);
        if (result.kind === 'reset') {
          reset();
          return;
        }
        if (result.kind === 'clarification') {
          renderClarification(result.clarification);
        } else {
          response.textContent = result.message;
          response.hidden = false;
          renderActions(result.actionsTaken);
        }
        prompt.focus();
      } catch (error) {
        if (submissionId !== submissionSequence) return;
        setBusy(false);
        formError.textContent = error.message;
        formError.hidden = false;
        prompt.focus();
      }
    });

    clearFiltersButton.addEventListener('click', () => {
      if (typeof onClearFilters === 'function') onClearFilters();
      else reset();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) {
        event.stopPropagation();
        close();
      }
    });

    return Object.freeze({ close, isMinimized, isOpen, open, reset, setMinimized });
  };

  window.createLaxFinderAdvisorUi = createLaxFinderAdvisorUi;
}());
