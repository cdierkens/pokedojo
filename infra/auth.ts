import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

export interface AuthArgs {
    /** Cloud Run URL (https://…) of the dev web service; its host is an authorized domain. */
    devServiceUrl: pulumi.Input<string>;
    project: string;
}

/**
 * Firebase Auth (Identity Platform) for user Workspaces.
 * Providers: anonymous (bootstrap), Google, email link.
 * See docs/adr/0007-firebase-client-writes-for-workspaces.md.
 */
export function createAuth({ devServiceUrl, project }: AuthArgs) {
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

    return { googleIdp, webApp, webAppConfig };
}
