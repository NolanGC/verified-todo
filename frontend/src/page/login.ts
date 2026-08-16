import { Input } from "@foldkit/ui";
import * as stylex from "@stylexjs/stylex";
import { Match as M, Option, Schema as S } from "effect";
import { Command, Submodel } from "foldkit";
import { type Html, type HtmlBuilder } from "foldkit/html";
import { m } from "foldkit/message";
import { ts } from "foldkit/schema";
import { evo } from "foldkit/struct";

import { FailedAuth, SignIn, SignUp, SucceededAuth } from "../auth";
import { shared, sx } from "../style";
import { colors, fontSize, layout, lineHeight, space } from "../tokens.stylex";

// The BetterAuth sign-in / sign-up form as a page submodel. Parents embed it
// with `h.submodel` and intercept `SucceededAuth` to transition themselves.

// MODEL

export const SignInMode = ts("SignInMode");
export const SignUpMode = ts("SignUpMode");
export const AuthMode = S.Union([SignInMode, SignUpMode]);
export type AuthMode = typeof AuthMode.Type;

export const Model = S.Struct({
  mode: AuthMode,
  name: S.String,
  email: S.String,
  password: S.String,
  pending: S.Boolean,
  error: S.Option(S.String),
  // Set by the parent while the boot-time `CheckSession` is in flight, so a
  // valid cookie doesn't flash the form before logging in.
  checkingSession: S.Boolean,
});
export type Model = typeof Model.Type;

export const init = (checkingSession: boolean): Model => ({
  mode: SignInMode(),
  name: "",
  email: "",
  password: "",
  pending: false,
  error: Option.none(),
  checkingSession,
});

export const setCheckingSession = (
  model: Model,
  checkingSession: boolean,
): Model => evo(model, { checkingSession: () => checkingSession });

// MESSAGE

export const UpdatedName = m("UpdatedName", { value: S.String });
export const UpdatedEmail = m("UpdatedEmail", { value: S.String });
export const UpdatedPassword = m("UpdatedPassword", { value: S.String });
export const SwitchedMode = m("SwitchedMode", { mode: AuthMode });
export const Submitted = m("Submitted");

export const Message = S.Union([
  UpdatedName,
  UpdatedEmail,
  UpdatedPassword,
  SwitchedMode,
  Submitted,
  // `SucceededAuth` is handled by the parent, so it's a no-op here.
  SucceededAuth,
  FailedAuth,
]);
export type Message = typeof Message.Type;

// UPDATE

type UpdateReturn = readonly [Model, ReadonlyArray<Command.Command<Message>>];

export const update = (model: Model, message: Message): UpdateReturn =>
  M.value(message).pipe(
    M.withReturnType<UpdateReturn>(),
    M.tagsExhaustive({
      UpdatedName: ({ value }) => [evo(model, { name: () => value }), []],
      UpdatedEmail: ({ value }) => [evo(model, { email: () => value }), []],
      UpdatedPassword: ({ value }) => [
        evo(model, { password: () => value }),
        [],
      ],
      SwitchedMode: ({ mode }) => [
        evo(model, { mode: () => mode, error: () => Option.none() }),
        [],
      ],
      Submitted: () => {
        if (model.pending) return [model, []];
        const { mode, name, email, password } = model;
        return [
          evo(model, { pending: () => true, error: () => Option.none() }),
          [
            mode._tag === "SignInMode"
              ? SignIn({ email, password })
              : SignUp({ name, email, password }),
          ],
        ];
      },
      SucceededAuth: () => [model, []],
      FailedAuth: ({ error }) => [
        evo(model, {
          pending: () => false,
          error: () => Option.some(error),
        }),
        [],
      ],
    }),
  );

// VIEW

const styles = stylex.create({
  panel: {
    marginInline: "auto",
    maxWidth: layout.narrow,
  },

  form: {
    marginTop: space.xxl,
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
  },

  fieldGroup: {
    display: "flex",
    flexDirection: "column",
    gap: space.xxs,
  },

  label: {
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    color: colors.textMuted,
  },

  modeSwitch: {
    marginTop: space.xl,
    fontSize: fontSize.sm,
    lineHeight: lineHeight.sm,
    color: { default: colors.textMuted, ":hover": colors.textHover },
    textDecorationLine: "underline",
    textUnderlineOffset: "4px",
  },
});

export const view = Submodel.defineView<Model, Message>(
  (model, h: HtmlBuilder<Message>): Html => {
    const isSignIn = model.mode._tag === "SignInMode";

    const field = (options: {
      id: string;
      label: string;
      type: string;
      value: string;
      onInput: (value: string) => Message;
      autocomplete: string;
    }): Html =>
      Input.view<Message>(
        {
          id: options.id,
          value: options.value,
          isDisabled: model.pending || model.checkingSession,
          onInput: options.onInput,
          toView: (attributes) =>
            h.div(
              [...sx(h, styles.fieldGroup)],
              [
                h.label(
                  [...attributes.label, ...sx(h, styles.label)],
                  [options.label],
                ),
                h.input([
                  ...attributes.input,
                  h.Type(options.type),
                  h.Autocomplete(options.autocomplete),
                  ...sx(h, shared.field),
                ]),
              ],
            ),
        },
        h,
      );

    return h.main(
      [...sx(h, shared.screen, shared.centered)],
      [
        h.div(
          [...sx(h, styles.panel)],
          [
            h.h1(
              [...sx(h, shared.heading)],
              [isSignIn ? "Sign in" : "Create an account"],
            ),
            h.form(
              [...sx(h, styles.form), h.OnSubmit(Submitted())],
              [
                isSignIn
                  ? h.empty
                  : field({
                      id: "auth-name",
                      label: "Name",
                      type: "text",
                      value: model.name,
                      onInput: (value) => UpdatedName({ value }),
                      autocomplete: "name",
                    }),
                field({
                  id: "auth-email",
                  label: "Email",
                  type: "email",
                  value: model.email,
                  onInput: (value) => UpdatedEmail({ value }),
                  autocomplete: "email",
                }),
                field({
                  id: "auth-password",
                  label: "Password",
                  type: "password",
                  value: model.password,
                  onInput: (value) => UpdatedPassword({ value }),
                  autocomplete: isSignIn ? "current-password" : "new-password",
                }),
                Option.match(model.error, {
                  onNone: () => h.empty,
                  onSome: (error) =>
                    h.p([...sx(h, shared.errorText), h.Role("alert")], [error]),
                }),
                h.button(
                  [
                    h.Type("submit"),
                    h.Disabled(model.pending || model.checkingSession),
                    ...sx(h, shared.button),
                  ],
                  [
                    model.checkingSession
                      ? "Checking session…"
                      : model.pending
                        ? isSignIn
                          ? "Signing in…"
                          : "Signing up…"
                        : isSignIn
                          ? "Sign in"
                          : "Sign up",
                  ],
                ),
              ],
            ),
            h.button(
              [
                h.Type("button"),
                h.OnClick(
                  SwitchedMode({
                    mode: isSignIn ? SignUpMode() : SignInMode(),
                  }),
                ),
                ...sx(h, styles.modeSwitch),
              ],
              [
                isSignIn
                  ? "No account? Sign up"
                  : "Already have an account? Sign in",
              ],
            ),
          ],
        ),
      ],
    );
  },
);
