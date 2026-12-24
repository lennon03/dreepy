plugins {
    kotlin("jvm") version "2.4.21"
    application
}

// the app's own protocol and socket code, not a copy of it
val head = "../../app/src/main/java/app/dreepy/player/head"

sourceSets.main {
    kotlin.setSrcDirs(listOf(".", head))
    kotlin.include("Phone.kt", "HeadLink.kt", "HeadServer.kt")
}

application { mainClass = "PhoneKt" }
