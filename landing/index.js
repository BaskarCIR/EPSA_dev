// initialization

const RESPONSIVE_WIDTH = 1024

let headerWhiteBg = false
let isHeaderCollapsed = window.innerWidth < RESPONSIVE_WIDTH
const collapseBtn = document.getElementById("collapse-btn")
const collapseHeaderItems = document.getElementById("collapsed-header-items")

const navToggle = document.querySelector("#nav-dropdown-toggle-0")
const navDropdown = document.querySelector("#nav-dropdown-list-0")


function onHeaderClickOutside(e) {

    if (!collapseHeaderItems.contains(e.target)) {
        toggleHeader()
    }

}

// Close mobile menu when navigation links are clicked
function closeMobileMenuOnNavClick() {
    const navLinks = document.querySelectorAll('.header-links');
    navLinks.forEach(link => {
        // Skip theme toggle button and other non-navigation elements
        if (link.id === 'theme-toggle' || link.onclick) {
            return;
        }
        
        link.addEventListener('click', function(e) {
            // Add smooth scrolling for anchor links
            const href = link.getAttribute('href');
            if (href && href.startsWith('#')) {
                e.preventDefault();
                const targetId = href.substring(1);
                const targetElement = document.getElementById(targetId);
                
                // Close mobile menu if it's open
                if (isHeaderCollapsed === false) {
                    toggleHeader();
                    // Add small delay to ensure menu closes before scrolling
                    setTimeout(() => {
                        if (targetElement) {
                            targetElement.scrollIntoView({
                                behavior: 'smooth',
                                block: 'start'
                            });
                        }
                    }, 300);
                } else {
                    // Menu is already closed, scroll immediately
                    if (targetElement) {
                        targetElement.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start'
                        });
                    }
                }
            }
        });
    });
}


function toggleHeader() {
    if (isHeaderCollapsed) {
        // collapseHeaderItems.classList.remove("max-md:tw-opacity-0")
        collapseHeaderItems.classList.add("max-lg:!tw-opacity-100", "tw-min-h-[90vh]")
        collapseHeaderItems.style.height = "90vh"
        collapseBtn.classList.remove("bi-list")
        collapseBtn.classList.add("bi-x", "max-lg:tw-fixed")
        isHeaderCollapsed = false

        document.body.classList.add("modal-open")

        setTimeout(() => window.addEventListener("click", onHeaderClickOutside), 1)

    } else {
        collapseHeaderItems.classList.remove("max-lg:!tw-opacity-100", "tw-min-h-[90vh]")
        collapseHeaderItems.style.height = "0vh"
        
        collapseBtn.classList.remove("bi-x", "max-lg:tw-fixed")  
        
        collapseBtn.classList.add("bi-list")
        document.body.classList.remove("modal-open")

        isHeaderCollapsed = true
        window.removeEventListener("click", onHeaderClickOutside)

    }
}

function responsive() {
    if (!isHeaderCollapsed){
        toggleHeader()
    }

    if (window.innerWidth > RESPONSIVE_WIDTH) {
        collapseHeaderItems.style.height = ""
        // Only add event listeners if navToggle exists (for dropdown functionality)
        if (navToggle) {
            navToggle.addEventListener("mouseenter", openNavDropdown)
            navToggle.addEventListener("mouseleave", navMouseLeave)
        }

    } else {
        isHeaderCollapsed = true
        // Only remove event listeners if navToggle exists
        if (navToggle) {
            navToggle.removeEventListener("mouseenter", openNavDropdown)
            navToggle.removeEventListener("mouseleave", navMouseLeave)
        }
    }
}
responsive()
window.addEventListener("resize", responsive)

/** Dark and light theme */
if (localStorage.getItem('color-mode') === 'dark' || (!('color-mode' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('tw-dark')
    updateToggleModeBtn()
} else {
    document.documentElement.classList.remove('tw-dark')
    updateToggleModeBtn()
}

// Initialize video poster based on current theme
updateVideoPoster()

function toggleMode(){
    //toggle between dark and light mode
    document.documentElement.classList.toggle("tw-dark")
    updateToggleModeBtn()
    
}

function updateToggleModeBtn(){

    const toggleIcon = document.querySelector("#toggle-mode-icon")
    
    if (document.documentElement.classList.contains("tw-dark")){
        // dark mode
        toggleIcon.classList.remove("bi-sun")
        toggleIcon.classList.add("bi-moon")
        localStorage.setItem("color-mode", "dark")
        
    }else{
        toggleIcon.classList.add("bi-sun")
        toggleIcon.classList.remove("bi-moon")
        localStorage.setItem("color-mode", "light")
    }
    
    // Update video poster based on theme
    updateVideoPoster()
}

function updateVideoPoster() {
    const video = document.getElementById("epsa-demo-video")
    const poster = document.getElementById("epsa-poster")
    if (video && poster) {
        if (document.documentElement.classList.contains("tw-dark")) {
            // Dark mode poster
            video.poster = "./assets/images/home/epsa_map_dark.png"
            poster.querySelector("img").src = "./assets/images/home/epsa_map_dark.png"
        } else {
            // Light mode poster
            video.poster = "./assets/images/home/epsa_map_light.png"
            poster.querySelector("img").src = "./assets/images/home/epsa_map_light.png"
        }
    }
}

function playEpsaDemo() {
    const video = document.getElementById("epsa-demo-video")
    const poster = document.getElementById("epsa-poster")
    
    if (video && poster) {
        // Hide poster and show video
        poster.classList.add("tw-hidden")
        video.classList.remove("tw-hidden")
        
        // Play the video
        video.play().catch(function(error) {
            console.log("Video play failed:", error)
            // Fallback: show poster again if video fails to play
            poster.classList.remove("tw-hidden")
            video.classList.add("tw-hidden")
        })
        
        // Optional: Add event listener to show poster again when video ends
        video.addEventListener('ended', function() {
            poster.classList.remove("tw-hidden")
            video.classList.add("tw-hidden")
        })
    }
}





// Only add event listeners if dropdown elements exist
if (navToggle) {
    navToggle.addEventListener("click", toggleNavDropdown)
}
if (navDropdown) {
    navDropdown.addEventListener("mouseleave", closeNavDropdown)
}

function toggleNavDropdown(){
    if (!navDropdown) return

    if (navDropdown.getAttribute("data-open") === "true"){
        closeNavDropdown()
    }else{
        openNavDropdown()
    }
}

function navMouseLeave(){
    setTimeout(closeNavDropdown, 100)
}

function openNavDropdown(event){
    if (!navDropdown) return

    navDropdown.classList.add("tw-opacity-100", "tw-scale-100", 
                            "max-lg:tw-min-h-[450px]", "max-lg:!tw-h-fit", "tw-min-w-[320px]")
    
    navDropdown.setAttribute("data-open", true)

}

function closeNavDropdown(event){
    if (!navDropdown) return

    // console.log("event target: ", event.target, event.target.contains(navDropdown))
    
    if (navDropdown.matches(":hover")){
        return
    }

    navDropdown.classList.remove("tw-opacity-100", "tw-scale-100", 
        "max-lg:tw-min-h-[450px]", "tw-min-w-[320px]", "max-lg:!tw-h-fit",)

    navDropdown.setAttribute("data-open", false)

}


const videoBg = document.querySelector("#video-container-bg")
const videoContainer = document.querySelector("#video-container")

function openVideo(){
    videoBg.classList.remove("tw-scale-0", "tw-opacity-0")
    videoBg.classList.add("tw-scale-100", "tw-opacity-100")
    videoContainer.classList.remove("tw-scale-0")
    videoContainer.classList.add("tw-scale-100")

    document.body.classList.add("modal-open")
}

function closeVideo(){
    // Pause and reset the video to prevent background playback
    const modalVideo = videoContainer ? videoContainer.querySelector("video") : null
    if (modalVideo) {
        try {
            modalVideo.pause()
            // Reset playback position so it starts from the beginning next time
            modalVideo.currentTime = 0
        } catch (e) {
            // no-op
        }
    }

    videoContainer.classList.add("tw-scale-0")
    videoContainer.classList.remove("tw-scale-100")

    setTimeout(() => {
        videoBg.classList.remove("tw-scale-100", "tw-opacity-100")
        videoBg.classList.add("tw-scale-0", "tw-opacity-0")
    }, 400)
   

    document.body.classList.remove("modal-open")

}

/**
 * Animations
 */



gsap.registerPlugin(ScrollTrigger)


gsap.to(".reveal-up", {
    opacity: 0,
    y: "100%",
})


// straightens the slanting image
gsap.to("#dashboard", {

    scale: 1,
    translateY: 0,
    // translateY: "0%",
    rotateX: "0deg",
    scrollTrigger: {
        trigger: "#hero-section",
        start: window.innerWidth > RESPONSIVE_WIDTH ? "top 95%" : "top 70%",
        end: "bottom bottom",
        scrub: 1,
        // markers: true,
    }

})

const faqAccordion = document.querySelectorAll('.faq-accordion')

faqAccordion.forEach(function (btn) {
    btn.addEventListener('click', function () {
        this.classList.toggle('active')

        // Toggle 'rotate' class to rotate the arrow
        let content = this.nextElementSibling
        let icon = this.querySelector(".bi-plus")

        // content.classList.toggle('!tw-hidden')
        if (content.style.maxHeight === '240px') {
            content.style.maxHeight = '0px'
            content.style.padding = '0px 18px'
            icon.style.transform = "rotate(0deg)"
            
        } else {
            content.style.maxHeight = '240px'
            content.style.padding = '20px 18px'
            icon.style.transform = "rotate(45deg)"
        }
    })
})

// Contact Form Handling
document.addEventListener('DOMContentLoaded', function() {
    const contactForm = document.querySelector('#contact form');
    if (contactForm) {
        contactForm.addEventListener('submit', handleContactFormSubmit);
    }
});

async function handleContactFormSubmit(event) {
    event.preventDefault();
    
    const form = event.target;
    const submitButton = form.querySelector('button[type="submit"]');
    const originalText = submitButton.textContent;
    
    // Show loading state
    submitButton.textContent = 'Sending...';
    submitButton.disabled = true;
    
    try {
        // Get form data
        const formData = new FormData(form);
        const contactData = {
            firstName: formData.get('firstName'),
            lastName: formData.get('lastName'),
            email: formData.get('email'),
            company: formData.get('company'),
            message: formData.get('message')
        };
        
        // Validate required fields
        if (!contactData.firstName || !contactData.lastName || !contactData.email || !contactData.message) {
            throw new Error('Please fill in all required fields.');
        }
        
        // Send to backend API
        const response = await fetch('https://epsa.app/backend/api/v1/contact/submit', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(contactData)
        });
        
        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || 'Failed to send message. Please try again.');
        }
        
        const result = await response.json();
        
        // Show success message
        showNotification('Success! ' + result.message, 'success');
        
        // Reset form
        form.reset();
        
    } catch (error) {
        console.error('Contact form error:', error);
        showNotification(error.message || 'Failed to send message. Please try again.', 'error');
    } finally {
        // Reset button state
        submitButton.textContent = originalText;
        submitButton.disabled = false;
    }
}

function showNotification(message, type = 'info') {
    // Create notification element
    const notification = document.createElement('div');
    notification.className = `tw-fixed tw-top-4 tw-right-4 tw-z-50 tw-px-6 tw-py-4 tw-rounded-lg tw-shadow-lg tw-transition-all tw-duration-300 tw-transform tw-translate-x-full`;
    
    // Set styles based on type
    if (type === 'success') {
        notification.className += ' tw-bg-green-500 tw-text-white';
    } else if (type === 'error') {
        notification.className += ' tw-bg-red-500 tw-text-white';
    } else {
        notification.className += ' tw-bg-blue-500 tw-text-white';
    }
    
    notification.textContent = message;
    
    // Add to page
    document.body.appendChild(notification);
    
    // Animate in
    setTimeout(() => {
        notification.classList.remove('tw-translate-x-full');
    }, 100);
    
    // Remove after 5 seconds
    setTimeout(() => {
        notification.classList.add('tw-translate-x-full');
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    }, 5000);
}

// ------------- reveal section animations ---------------

const sections = gsap.utils.toArray("section")

sections.forEach((sec) => {

    const revealUptimeline = gsap.timeline({paused: true, 
                                            scrollTrigger: {
                                                            trigger: sec,
                                                            start: "10% 80%", // top of trigger hits the top of viewport
                                                            end: "20% 90%",
                                                            // markers: true,
                                                            // scrub: 1,
                                                        }})

    revealUptimeline.to(sec.querySelectorAll(".reveal-up"), {
        opacity: 1,
        duration: 0.8,
        y: "0%",
        stagger: 0.2,
    })


})

// Initialize mobile menu close functionality
document.addEventListener('DOMContentLoaded', function() {
    closeMobileMenuOnNavClick();
});
