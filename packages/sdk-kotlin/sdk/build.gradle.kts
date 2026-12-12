plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    `maven-publish`
}

android {
    namespace = "xyz.subiza.sdk"
    compileSdk = 35

    defaultConfig {
        minSdk = 24
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures {
        compose = true
        buildConfig = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    publishing {
        singleVariant("release")
    }

    testOptions {
        unitTests {
            // org.json is part of the Android runtime; unit tests get the real
            // implementation through the org.json:json test dependency instead.
            isIncludeAndroidResources = false
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // The one deliberate dependency pair: Android has no framework WebSocket
    // client, and OkHttp is the de-facto platform standard. Everything else
    // (JSON via org.json, concurrency via coroutines) is platform-provided.
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")

    // Compose for the chat sheet UI.
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")

    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    // Real org.json implementation for JVM unit tests (android.jar stubs throw).
    testImplementation("org.json:json:20250107")
    testImplementation("org.junit.jupiter:junit-jupiter:5.12.2")
    testImplementation("org.jetbrains.kotlin:kotlin-test")
}

tasks.withType<Test> {
    useJUnitPlatform()
}

// Publish-ready Maven coordinates: xyz.subiza:sdk — the actual publishing is
// deliberately not wired to any repository yet.
afterEvaluate {
    configure<PublishingExtension> {
        publications {
            create<MavenPublication>("release") {
                groupId = "xyz.subiza"
                artifactId = "sdk"
                version = "0.1.0"

                from(components.findByName("release"))

                pom {
                    name.set("Subiza Android SDK")
                    description.set(
                        "Android SDK for the Subiza support chat platform — headless session " +
                            "client, realtime conversations, and a Jetpack Compose chat UI.",
                    )
                    url.set("https://subiza.xyz")
                    licenses {
                        license {
                            name.set("The Apache License, Version 2.0")
                            url.set("https://www.apache.org/licenses/LICENSE-2.0.txt")
                        }
                    }
                    scm {
                        url.set("https://github.com/jeandedieuh/subiza/tree/main/packages/sdk-kotlin")
                    }
                }
            }
        }
    }
}
