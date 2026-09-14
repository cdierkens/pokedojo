import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface AuthArgs {
    /** Cloud Run URL (https://…) of the dev web service; its host is an authorized domain. */
    devServiceUrl: pulumi.Input<string>;
    /** Deploy SA's roles/firebaserules.admin binding; the ruleset waits on it so first deploy doesn't 403. */
    firebaseRulesAdmin: pulumi.Resource;
    project: string;
}

/**
 * Firebase Auth (Identity Platform) for user Workspaces, plus the Firestore
 * security rules release. Providers: anonymous (bootstrap), Google, email link.
 * See docs/adr/0008-server-verified-identity-and-workspace-writes.md.
 */
export function createAuth({ devServiceUrl, firebaseRulesAdmin, project }: AuthArgs) {
    const config = new pulumi.Config();

    const devServiceHost = pulumi.output(devServiceUrl).apply(
        (url) => new URL(url).host,
    );

    const identityToolkitApi = new gcp.projects.Service("identitytoolkit-api", {
        project,
        service: "identitytoolkit.googleapis.com",
        disableOnDestroy: false,
    });

    const firebaseApi = new gcp.projects.Service("firebase-api", {
        project,
        service: "firebase.googleapis.com",
        disableOnDestroy: false,
    });

    const firebaseProject = new gcp.firebase.Project("pokedojo-firebase", {
        project,
    }, { dependsOn: [firebaseApi] });

    // Creating the Firebase project auto-enables Identity Platform, so this
    // config already exists server-side and must be adopted rather than
    // created. `import` is idempotent once the resource is in state.
    const authConfig = new gcp.identityplatform.Config("pokedojo-auth", {
        project,
        authorizedDomains: devServiceHost.apply((host) => [
            "localhost",
            "pokedojo.pro",
            "www.pokedojo.pro",
            "dev.pokedojo.pro",
            host,
        ]),
        signIn: {
            allowDuplicateEmails: false,
            anonymous: { enabled: true },
            email: { enabled: true, passwordRequired: false },
            // Declared (disabled) because the API always returns this block;
            // omitting it leaves a perpetual diff in `pulumi preview`.
            phoneNumber: { enabled: false, testPhoneNumbers: {} },
        },
    }, {
        dependsOn: [identityToolkitApi, firebaseProject],
        import: `projects/${project}/config`,
    });

    // Google sign-in requires an OAuth client (GCP console → Credentials).
    // Optional so the stack deploys before that client exists; anonymous +
    // email-link providers work regardless.
    const googleClientId = config.get("googleOauthClientId");
    const googleIdp = googleClientId === undefined
        ? undefined
        : new gcp.identityplatform.DefaultSupportedIdpConfig("google-idp", {
            project,
            idpId: "google.com",
            clientId: googleClientId,
            clientSecret: config.requireSecret("googleOauthClientSecret"),
            enabled: true,
        }, { dependsOn: [authConfig] });

    const webApp = new gcp.firebase.WebApp("pokedojo-web-app", {
        project,
        displayName: "PokeDojo Web",
    }, { dependsOn: [firebaseProject] });

    const webAppConfig = webApp.appId.apply((appId) =>
        gcp.firebase.getWebAppConfig({ webAppId: appId, project }),
    );

    // Firestore security rules. The source of truth is the repo-root
    // firestore.rules (tested against the emulator in CI); a content change
    // creates a new immutable Ruleset and repoints the release at it.
    const firebaseRulesApi = new gcp.projects.Service("firebaserules-api", {
        project,
        service: "firebaserules.googleapis.com",
        disableOnDestroy: false,
    });

    const firestoreRules = new gcp.firebaserules.Ruleset("firestore-rules", {
        project,
        source: {
            files: [{
                name: "firestore.rules",
                content: readFileSync(resolve(__dirname, "..", "firestore.rules"), "utf8"),
            }],
        },
    }, { dependsOn: [firebaseRulesApi, firebaseProject, firebaseRulesAdmin] });

    // Imported once from the original `firebase deploy` release (see
    // docs/infrastructure.md). The provider replaces the release when the
    // ruleset changes; the name is fixed, so delete first to avoid a
    // duplicate-name create. Firestore denies all client access while no
    // release exists, which matches these rules.
    const firestoreRulesRelease = new gcp.firebaserules.Release("firestore-rules-release", {
        project,
        name: "cloud.firestore",
        rulesetName: pulumi.interpolate`projects/${project}/rulesets/${firestoreRules.name}`,
    }, { deleteBeforeReplace: true, dependsOn: [firestoreRules] });

    return { firestoreRulesRelease, googleIdp, webApp, webAppConfig };
}
