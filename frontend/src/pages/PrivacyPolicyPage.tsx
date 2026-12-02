import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";

export default function PrivacyPolicyPage() {
    const navigate = useNavigate();

    const handleGoBack = () => {
        navigate(-1);
    };

    return (
        <div className="flex min-h-svh flex-col items-center justify-center p-4 md:p-6"
            style={{
                backgroundImage: 'url("/img/Login-bg.png")',
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat'
            }}>
            <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 max-w-4xl w-full">
                <CardContent className="p-6 md:p-8">
                    <div className="mb-6">
                        <h1 className="text-3xl md:text-4xl font-bold mb-4 text-white drop-shadow">
                            Privacy Policy
                        </h1>
                        <p className="text-gray-300 text-sm mb-6">
                            Last updated: January 20, 2026
                        </p>
                    </div>

                    <div className="prose prose-invert max-w-none text-gray-200 space-y-6 overflow-y-auto max-h-[60vh] pr-2">
                        <section>
                            <p className="text-gray-300 leading-relaxed mb-4">
                                Solar Industry Resources, LLC ("CIR") recognizes the importance of your privacy. This policy governs the manner in which CIR collects, uses, maintains and discloses information collected from users (each, a "User") of the EPSA platform, accessible via epsa.app website ("Site").
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-4">
                                Please read this privacy policy carefully to understand our policies and practices regarding your information and how CIR will treat it. If you do not agree with our policies and practices, you can choose not to use the Site. By accessing or using the Site, including submitting requests or uploading User Content (as defined in Terms & Conditions), you agree to this privacy policy.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Scope of this Privacy Policy</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                This privacy policy applies to CIR's collection, use and disclosure of personal and other information through the Site. EPSA is an online platform owned and operated by CIR that provides Users with access to certain industry-focused services, including the ability to request customized Reports and upload related User Content in connection with those requests.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                This Privacy Policy governs all information collected through the Site, including personal information provided by Users, metadata, browsing activity, payment data and any User Content uploaded or submitted through the Site in connection with CIR's subscription-based services and reports.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                It does not apply to information that CIR collect by other means, such as information you share with us verbally, in writing, in email messages to our employees, or to information obtained during the course of providing services to a customer. This privacy policy also does not cover information collected by any other company, third-party site or third-party application that may link to the Site, or that can be accessed from the Site. This Privacy Policy is not applicable to any information collected offline or via channels other than this Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                Please note that this privacy policy does not apply to personal information collected and processed about CIR employees, job applicants or independent contractors. If you are a CIR employee, job applicant or independent contractor, please contact CIR at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>{" "}
                                to obtain our privacy practices pertaining to you.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">The Site</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                When you visit the Site, CIR collect technical information such as the identity of your Internet Protocol (IP) address, your computer's or device's operating system and browser type, geolocation data, and the pages of Site that you visit. Most browsers automatically transmit this type of information to websites. CIR will anonymize your IP address. CIR collect this information to administer and manage Site, to ensure that it functions properly and to obtain and review website-related statistics and information (for example, verifying system and server integrity) and gathering demographic information.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR follow a standard procedure of using log files. These files log visitors when they visit websites and is a part of hosting services' analytics. The information collected by log files include internet protocol (IP) addresses, browser type, Internet Service Provider (ISP), date and time stamp, referring/exit pages, and possibly the number of clicks. These are not linked to any information that is personally identifiable. CIR uses such data only to assist us in providing an effective service (e.g., to adapt the Site to the needs of your end user device or to allow you to log into the Site). This data collection is necessary to provide you with the Site. The legal basis for this processing activity is Article 6 (1) 1 lit. b of the European General Data Protection Regulation ("GDPR").
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                If a User chooses to submit data through one of our contact forms or gets in touch directly through a public-facing e-mail address, the information provided is automatically passed on to CIR. This data will be used to contact you in relation to your specific request or to contact you with ongoing organisational updates and information. CIR will not collect any personal data from you that CIR do not need.
                            </p>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                Your data captured by one of our contact forms will only be used to contact you for the specific reason of discussing your contact request. This information can then be deleted at your request. Any information about you that CIR use for marketing purposes may be kept with us until you notify us that you no longer wish to be contacted.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Personal Information</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                In order to effectively provide you access to the services and features offered on the Site, CIR may collect personal identification information that can be directly associated with a specific person, including but no limited to your first and last name, e-mail address, job title, organization, age, date of birth, contact number, geographic information such as parcels or asset locations and other relevant identifiers from Users in a variety of ways, including, but not limited to, when Users visit the Site, register for an account, submit requests, upload User Content, complete forms, and in connection with other activities, services, features or resources CIR makes available on the Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                If you subscribe to services or pay fees for access to features or reports available on the Site, CIR will collect the necessary billing and payment details, including where applicable, valid credit card information or other financial data, solely for the purpose of processing the transaction.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Users may visit the Site anonymously. CIR does not collect any personal information about you unless you voluntarily provide it to CIR. However, you may be required to provide certain personal information to CIR for usage of certain features of the Site. These may include: (a) registering for a User account; (b) requesting a report or uploading related User Content; (c) subscribing to CIR's services or newsletters; (d) participating in surveys, polls, or promotions; (e) sending communications via contact forms or emails; (f) providing payment information for purchases made through the Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Much of the personal identification information collected is provided directly by you. Additional demographic, usage, or activity-based data may also be collected, either directly or through analytics tools, to help CIR improve the Site and its offerings. Users are under no obligation to provide CIR with personal identification information; however, refusal to do so may limit access to certain Site features, services, or transactions.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR may use your information for, but not limited to, communicating with you in relation to services you have requested from CIR. CIR also may gather additional personal or non-personal information in the future. Users can always refuse to supply personal identification information, except that it may prevent them from engaging in certain Site related activities.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Wherever possible, CIR aim to obtain your explicit consent to process this information, for example, by asking you to agree to our use of cookies. Sometimes you might give your consent implicitly, such as when you send us a message by e-mail to which you would reasonably expect us to reply.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Except where you have consented to our use of your information for a specific purpose, CIR do not use your information in any way that would identify you personally. CIR may aggregate it in a general way and use it to provide class information, for example, to monitor the performance of a particular page on our Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                If you have explicitly consented, CIR may from time to time pass your name and contact information to selected associates whom CIR consider may provide services you would find useful.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR continue to process your information on this basis until you withdraw your consent, or it can be reasonably assumed that your consent no longer exists.
                            </p>
                            <p className="text-gray-300 leading-relaxed font-semibold">
                                BY REGISTERING WITH OR USING THE SITE, YOU CONSENT TO THE COLLECTION, USE, AND DISCLOSURE OF YOUR PERSONAL IDENTIFICATION INFORMATION AS SET OUT IN THIS PRIVACY POLICY.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">With whom CIR Will share Your Information</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR do not sell, trade, or rent Users' personal identification information to others. CIR may share generic aggregated demographic information not linked to any personal identification information regarding visitors and Users with our business partners, trusted affiliates and advertisers for the purposes outlined herein.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR may use contractors, vendors and/ or third-party service providers to help us operate our business and the Site or administer activities on our behalf, such as sending out newsletters or surveys. CIR may share your information with these third parties for those limited purposes. The legal basis for this data transfer and processing activity is Art. 28 GDPR in conjunction with the data processing agreements we concluded with respective third party companies. Therefore, our contractors will only use your personal data to the extent necessary to perform their functions and will be contractually bound to process your personal data only on our behalf and in compliance with our requests.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                We may disclose your personal data if legally entitled or required to do so (for example if required by law or by a court order). The legal basis for this processing is Art. 6 (1) 1 lit. C GDPR.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                CIR may also share your personal information with courts, law enforcement authorities, regulators, attorneys or other parties when it is reasonably necessary for the establishment, exercise or defense of a legal or equitable claim, for purposes of an alternative dispute resolution process, or to meet national security and law enforcement requirements; to comply with a subpoena or court order, legal process, or other legal requirement or when CIR believe in good faith that such disclosure is necessary to comply with the law, prevent imminent physical harm or material financial loss; to investigate, prevent or take action concerning illegal activities, suspected fraud, threats to CIR, any of its employees, its staff or property; to protect and defend the rights or property of CIR; to act under exigent circumstances to protect the personal safety of users of CIR, or the public and/or as necessary in connection with an investigation of fraud, intellectual property infringement, piracy or other unlawful activity.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Contacting CIR's Support Team</h2>
                            <p className="text-gray-300 leading-relaxed">
                                When you contact us, whether by telephone, through the Site or by e-mail, CIR collect the data you have given to us in order to reply with the information you need. CIR record your request and our reply in order to increase the efficiency of our business. CIR keep personally identifiable information associated with your messages, such as your name and email address so as to be able to track our communications with you to provide high-quality service and respond to or resolve your query.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Web Browser Cookies</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                The Site may use "cookies" to enhance User experience. Users' web browser places cookies on their hard drive for record-keeping purposes and sometimes to track information about them. Users may choose to set their web browser to refuse cookies or to alert them when cookies are being sent. If they do so, note that some parts of the Site may not function properly. CIR uses Cookies to help improve the performance of the Site. Cookies allow us to review the number of Users to the Site and a User's usage patterns; to track key performance indicators such as pages visited, frequency of visits, downloads and other statistical information; to identify whether a User is viewing the mobile or desktop version of our Site; to recognize if a User returns to our Site; to store information about a User's visits; and to remember a User's preferences. CIR may also cookies to facilitate user sessions during request submission or report access features on the Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                You may be able to disallow cookies by modifying the settings in your browser. To learn more about cookies and how to disallow or manage them, go to:{" "}
                                <a href="http://www.allaboutcookies.org/" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    http://www.allaboutcookies.org/
                                </a>
                                . If you choose not to accept cookies, you may be unable to access certain parts or pages of the Site, or certain parts or pages of the Site may not function properly.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">How CIR use Collected Information</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR may collect and use Users' information for the following purposes:
                            </p>
                            <ul className="list-disc list-inside text-gray-300 space-y-1 ml-4">
                                <li>To run a promotion, contest, survey or other Site feature.</li>
                                <li>To send Users information they agreed to receive about topics CIR believes will be of interest to them.</li>
                                <li>To send periodic emails. CIR may use the email address to respond to their inquiries, questions, and/or other requests. If Users decide to opt-in to our mailing list, they will receive emails that may include company news, updates, related product or service information, etc. If at any time the User would like to unsubscribe from receiving future emails, CIR includes detailed unsubscribe instructions at the bottom of each email or the User may contact us via the Site.</li>
                                <li>Deliver any requested information or services, including customized reports, or to provide you with customer support.</li>
                                <li>Operate, present to you, improve or modify the Site; update and maintain client, subscription or email lists; and for other internal purposes.</li>
                                <li>Respond to lawful requests for information through court orders, subpoenas, warrants and other legal process or obligations.</li>
                                <li>Enforce the Site's terms of use or for the establishment, exercise or defence of legal claims.</li>
                                <li>Protect the operations of CIR, or the safety, security and privacy of CIR, its employees and staff, and its customers or third parties. This potentially includes sharing information with others for purposes of fraud protection, information security and related matters.</li>
                                <li>Notify you about changes to the Site, changes to the information, subscriptions or services CIR provide on or through the Site, or changes to this privacy policy.</li>
                                <li>Perform any other processing that CIR describes when you provide the information and for any other purpose with your consent.</li>
                            </ul>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                CIR will not use your personal data for making any automated decisions affecting you or your legal rights or for creating profiles other than as described above.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">How CIR protect your Information</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR adopts appropriate data collection, storage, and processing practices and security measures to protect against unauthorised access, alteration, disclosure or destruction of your personal information, username, password, transaction information and data stored on the Site. The Site is in compliance with PCI vulnerability standards in order to create as secure an environment as possible for Users.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Third-party Websites</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Users may find content on the Site that links to the sites and services of our partners, suppliers, advertisers, sponsors, licensors and other third parties. CIR do not control the content or links that appear on these sites and are not responsible for the practices employed by websites linked to or from the Site.
                            </p>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                In addition, these sites or services, including their content and links, may be constantly changing. These sites and services may have their own privacy policies and customer service policies. Browsing and interaction on any other website, including websites which have a link to the Site, are subject to that website's own terms and policies.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                CIR is not responsible for the content of any third-party website, and the inclusion of any links to such third-party websites does not constitute or imply any recommendation, approval or endorsement of such third-party websites.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Analysis Tools and Marketing</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR will, from time to time, use User's data for:
                            </p>
                            <div className="ml-4">
                                <p className="text-gray-300 leading-relaxed mb-2"><strong>Google Analytics:</strong></p>
                                <p className="text-gray-300 leading-relaxed mb-2">
                                    The Site uses Google Analytics, a web analytics service provided by Google, Inc. ("Google"). Google Analytics uses cookies to help us analyse how users use the Site. The information generated by the cookie about your use of the Site (including your IP address) will be transmitted to and stored by Google on servers in the United States. The Site uses Google Analytic's IP anonymisation function. Google will truncate/anonymise the last octet of the IP address for Member States of the European Union as well as for other parties to the agreement on the European Economic Area. Only in exceptional cases, the full IP address is sent to and shortened by Google servers in the USA. On CIR's behalf, Google will use this information for the purpose of evaluating User's use of the Site, compiling reports on Site activity and providing other services relating to Site activity and internet usage to CIR. Google will not associate your IP address with any other data held by Google. CIR may use analytics to understand how Users interact with the Site, including tracking when reports are requested or User Content is uploaded. You may refuse the use of cookies by selecting the appropriate settings on your browser. However, please note that if you do this, you may not be able to use the full functionality of this Site.
                                </p>
                                <p className="text-gray-300 leading-relaxed mb-2">
                                    Furthermore, you can prevent Google's collection and use of data (cookies and IP address) by downloading and installing the browser plug-in available under{" "}
                                    <a href="https://tools.google.com/dlpage/gaoptout?hl=en" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://tools.google.com/dlpage/gaoptout?hl=en
                                    </a>
                                    .
                                </p>
                                <p className="text-gray-300 leading-relaxed mb-2">
                                    An opt-out cookie will be set to prevent the future collection of your information when you visit the Site. Further information can be found under{" "}
                                    <a href="https://developers.google.com/analytics/devguides/collection/analyticsjs/cookie-usage" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://developers.google.com/analytics/devguides/collection/analyticsjs/cookie-usage
                                    </a>
                                    .
                                </p>
                                <p className="text-gray-300 leading-relaxed mb-2">
                                    You can read more information about Google's compliance information here:{" "}
                                    <a href="https://privacy.google.com/businesses/compliance/" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://privacy.google.com/businesses/compliance/
                                    </a>
                                    .
                                </p>
                                <p className="text-gray-300 leading-relaxed mb-4">
                                    For more information about the handling of user data by Google Analytics, please consult Google's Data Privacy Declaration at:{" "}
                                    <a href="https://support.google.com/analytics/answer/6004245?hl=en" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://support.google.com/analytics/answer/6004245?hl=en
                                    </a>
                                    .
                                </p>
                                <p className="text-gray-300 leading-relaxed mb-4">
                                    <strong>PostHog:</strong> CIR uses PostHog, a product analytics platform, to understand how Users interact with the Site, track feature usage, and improve our services. PostHog collects information about your interactions with the Site, including page views, clicks, and other usage data. This information helps us analyze user behavior and improve the Site's functionality. PostHog may use cookies and similar tracking technologies. For more information about PostHog's privacy practices, please visit{" "}
                                    <a href="https://posthog.com/privacy" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://posthog.com/privacy
                                    </a>
                                    . You can opt-out of PostHog tracking by contacting us at{" "}
                                    <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                        support@epsa.app
                                    </a>
                                    .
                                </p>
                                <p className="text-gray-300 leading-relaxed">
                                    <strong>Zoom Info:</strong> CIR uses Zoom Info for the purposes of e-mail marketing. For more information on privacy policy of Zoom Info, please visit{" "}
                                    <a href="https://www.zoominfo.com/legal/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                        https://www.zoominfo.com/legal/privacy-policy
                                    </a>
                                    .
                                </p>
                            </div>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Hosting and Content Delivery Networks (CDN)</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                We are hosting our website with Hostinger VPS (Virtual Private Server). When you visit the Site, your personal data will be processed on Hostinger servers. For more information about Hostinger's data privacy practices, please visit{" "}
                                <a href="https://www.hostinger.com/privacy-policy" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://www.hostinger.com/privacy-policy
                                </a>
                                .
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                We use Cloudflare as our Content Delivery Network (CDN) to improve the performance and security of the Site. Cloudflare may process your personal data, including IP addresses and other technical information, to provide CDN services, DDoS protection, and other security features. This may result in the transfer of personal data to Cloudflare's servers, which may be located in various countries. For more information about Cloudflare's privacy practices and data processing, please visit{" "}
                                <a href="https://www.cloudflare.com/privacy/" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://www.cloudflare.com/privacy/
                                </a>
                                . Cloudflare's data processing is subject to their Data Processing Addendum, which includes standard contractual clauses for data transfers outside the European Union.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Data Storage</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                <strong>Firebase (User Data):</strong> CIR stores user account information, profile data, project data, and other user-generated content in Firebase (Google Cloud Platform). This includes personal identification information such as names, email addresses, phone numbers, organization information, and user preferences. Firebase provides secure, scalable cloud storage and authentication services. Your user data is stored in Firebase's secure databases and is subject to Firebase's security measures and data processing practices. For more information about Firebase's privacy and security practices, please visit{" "}
                                <a href="https://firebase.google.com/support/privacy" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://firebase.google.com/support/privacy
                                </a>
                                {" "}and{" "}
                                <a href="https://cloud.google.com/security" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://cloud.google.com/security
                                </a>
                                . Data stored in Firebase may be processed on servers located in various regions, including the United States. Firebase's data processing is subject to Google Cloud Platform's Data Processing Addendum, which includes standard contractual clauses for data transfers outside the European Union.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                <strong>AWS Postgres RDS (GIS Data):</strong> CIR stores geographic information system (GIS) data, spatial data, environmental constraint data, parcel information, and other geospatial datasets in Amazon Web Services (AWS) Postgres RDS (Relational Database Service). This includes geographic boundaries, mapping data, constraint analyses, and related spatial information used for site analysis and reporting. AWS Postgres RDS provides secure, managed database services for storing and querying spatial data. For more information about AWS's privacy and data security practices, please visit{" "}
                                <a href="https://aws.amazon.com/privacy/" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://aws.amazon.com/privacy/
                                </a>
                                {" "}and{" "}
                                <a href="https://aws.amazon.com/compliance/gdpr-center/" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://aws.amazon.com/compliance/gdpr-center/
                                </a>
                                . GIS data stored in AWS RDS may be processed on servers located in various regions, including the United States. AWS's data processing is subject to their Data Processing Addendum, which includes standard contractual clauses for data transfers outside the European Union.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Site's use of Re-marketing</h2>
                            <p className="text-gray-300 leading-relaxed">
                                Re-marketing involves placing a cookie on your computer when you browse the Site in order to be able to serve you an advertisement for our services when you visit some other website. CIR may use a third party to provide us with re-marketing services from time to time. If so, then if you have consented to our use of cookies, you may see advertisements for our services on other websites.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Access to User's Personal Information</h2>
                            <p className="text-gray-300 leading-relaxed">
                                At any time, you may review or update personally identifiable information that CIR hold about you, by request in writing. To obtain a copy of any information that is not provided on the Site, User may send us a request at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                . After receiving the request, CIR will inform you of the expected timeline for providing you with the information.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">How long will Personal Information be retained?</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR will retain your personal information for as long as the information is needed to fulfil the purposes for which it was collected and for any additional period that may be required or permitted by law. In general, data retention periods are determined to take into consideration:
                            </p>
                            <ul className="list-disc list-inside text-gray-300 space-y-1 ml-4">
                                <li>The duration of our relationship (e.g. contract performance duration, account de-activation, your legitimate need to be recognised when you contact us)</li>
                                <li>Legal requirements for keeping data</li>
                                <li>Statute of limitations</li>
                                <li>Removal of your information</li>
                            </ul>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                If you wish us to remove personally identifiable information from our website, you may contact us at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                . This may limit the service(s) CIR can provide to you.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Children's Information</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR does not knowingly collect any Personal Identifiable Information from children under the age of 13. If you think that your child provided this kind of information on our website, CIR strongly encourage you to contact us immediately and CIR will do our best efforts to promptly remove such information from our records.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Verification of User's Information</h2>
                            <p className="text-gray-300 leading-relaxed">
                                When CIR receive any request to access, edit or delete personally identifiable information CIR shall first take reasonable steps to verify your identity before granting you access or otherwise taking any action. This is important to safeguard your information.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Encryption of Data</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR use Secure Sockets Layer (SSL) certificates to verify our identity to your browser and to encrypt any data you provide. Whenever information is transferred between us, you can check that it is done so using SSL by looking for a closed padlock symbol or other trust marks in your browser's URL bar or toolbar.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Limitation of Liability</h2>
                            <p className="text-gray-300 leading-relaxed">
                                Use of this Site is at the User's own risk and CIR expressly disclaims all liability with respect to actions taken or not taken based on any contents of this Site. The contents of the Site contain general information and, and CIR does not make any claims, promises or guarantees about the accuracy, completeness, currency or adequacy of the contents or information contained or linked to herein. The materials on this Site may be changed, improved or updated without notice. CIR is not responsible for any errors or omissions in the content of this Site or for damages arising from the use or performance of this Site under any circumstances.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Intellectual Property Policy</h2>
                            <p className="text-gray-300 leading-relaxed">
                                The logos used on this Site are the property of CIR and are protected by the intellectual property laws of the United States. You may make a copy of the materials posted on this Site for your own personal, non-commercial use, but you may not make or distribute copies of any part of this Site for any other purpose.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">No Legal Advice or Attorney-Client Relationship Intended</h2>
                            <p className="text-gray-300 leading-relaxed">
                                Nothing contained in this privacy policy, Site or its disclaimer is intended to provide legal advice, or to create a contractual or attorney-client relationship. You agree that visiting the Site or providing information to the Site does not create a contractual or attorney-client relationship.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Confidentiality</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                CIR do not knowingly reveal any personal information that is provided by Users through the Site to any third parties except as provided in this privacy policy. All personal information provided by Users is kept secure, in accordance with legal requirements and practices customarily used in our industry, in an effort to prevent unauthorized use of personal information.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                CIR reserves the right to transfer any information we have about you in the event we sell or transfer all or a portion of our business or assets. Should such a sale or transfer occur, we will use reasonable efforts to direct the transferee to use the personal information you have provided through this web site in a manner that is consistent with this Privacy Policy.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">No Solicitation</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR request that you not use any of the information on this Site, including without limitation, the email addresses that are posted here, to transmit, distribute or facilitate the distribution of unsolicited bulk email or other advertisements to CIR or any of its employees, and any such use of the information on this Site is a violation of the terms of use of this Site.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Information Security</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR have implemented technical and organizational security measures designed to protect your personal information from inadvertent or unauthorized access, use, disclosure, alteration or destruction, including encryption in some circumstances. No method of data storage or data transmission over the internet, however, is guaranteed to be completely secure. Your use of the Site, and any personal information that you transmit over the internet to the Site, is at your own risk. CIR is not responsible for the circumvention of any privacy settings or security measures contained on the Site.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Transfers and Disclosure of Personal Data with Affiliates</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                Within the CIR group of companies, CIR may transfer and disclose personal data concerning you to countries outside your country of residence and outside the EU/US. The legal basis for such transfer is CIR's legitimate interest pursuant to Article 6(1)(f) of the General Data Protection Regulation (GDPR), in the provision of a shared custom support, administration and internal IT department as well as CIR group's legitimate interest to guarantee smooth operations between our entities for the purposes set out above. Within the scope of our information sharing activities set out above, your personal data may be transferred to other countries (including countries outside the European Union) which may have different data protection standards than your country of residence. While such information is outside of your country, it is subject to the laws of the country in which it is located, and may be subject to disclosure to the governments, courts or law enforcement or regulatory agencies of such other country, pursuant to the laws of such country. However, CIR will endeavour to take reasonable measures to keep up an adequate level of data protection also when sharing your personal data with such countries. CIR shall not be liable for losses or damages arising from such transfers, provided reasonable safeguards are in place.
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                In the case of a transfer outside of the European Union, this transfer is safeguarded by the EU Standard Contractual Clauses. You can find further information about the aforementioned safeguards under:{" "}
                                <a href="https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/standard-contractual-clauses-scc_en" target="_blank" rel="noopener noreferrer" className="text-blue-200 hover:underline">
                                    https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/standard-contractual-clauses-scc_en
                                </a>
                                .
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">IRS Circular 230 Notice</h2>
                            <p className="text-gray-300 leading-relaxed">
                                In accordance with IRS requirements, this is to inform you that any information on this Site that could be construed as U.S. tax advice is not written or intended to be used, and cannot be used, for the purposes of (i) avoiding penalties under the Internal Revenue Code or (ii) promoting, marketing or recommending to another party any transaction or matter addressed on this Site.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">California Visitors</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                As a resident of California, in addition to the above-mentioned rights the California Online Privacy Protection Act ("CalOPPA") grants specific rights summarized below, which you can in principle exercise free of charge, subject to statutory exceptions, regarding your data. To exercise any of your rights, you can file a request via email at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                .
                            </p>
                            <p className="text-gray-300 leading-relaxed">
                                California Civil Code Section 1798.83, known as the "Shine The Light" law, permits Users who are California residents to request and obtain from us a list of what personal information (if any) CIR disclosed to third parties for direct marketing purposes in the preceding calendar year and the names and addresses of those third parties. Such requests may be made only once a year and are free of charge.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Visitors from Outside the United States</h2>
                            <p className="text-gray-300 leading-relaxed">
                                The Site is hosted in the United States (U.S.), and our servers are located in U.S. It is possible that certain information will be stored on servers in multiple other countries on the "cloud" or other similar distributed hosting platforms. If you are visiting the Site from outside the U.S., any information you voluntarily provide via the Site and any technical information from the browser of your computer, tablet or mobile device will be transferred out of your country and into the U.S. where our company and its affiliates is located. The laws and protections available to the privacy of your personal information in the U.S. may significantly differ from the protections available in your country. Personal data transferred to the U.S. may be subject to lawful access requests by state and federal authorities in the U.S. If you do not want any personal information to be transferred to the U.S., please do not provide that information via our Site.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Visitors from the European Union</h2>
                            <p className="text-gray-300 leading-relaxed mb-2">
                                If you are in the EU, in addition to the above-mentioned rights the GDPR grants you specific rights, summarized below, which you can in principle exercise free of charge, subject to statutory exceptions, regarding your data.
                            </p>
                            <ul className="list-disc list-inside text-gray-300 space-y-1 ml-4">
                                <li><strong>Right to withdraw consent:</strong> Wherever CIR rely on your consent, you will be able to withdraw that consent at any time you choose and at your own initiative by contacting us at{" "}
                                    <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                        support@epsa.app
                                    </a>
                                    .</li>
                                <li><strong>Right to access and rectify your data:</strong> You have the right to access, review, and rectify your personal information in our possession. You have the right to obtain a copy of your personal data free of charge so long as it does not adversely affect the rights of others. CIR may charge a reasonable fee based on administrative costs for additional copies.</li>
                                <li><strong>Right to erasure:</strong> You have a right to request that data be deleted or erased when it is no longer needed for the purposes for which it was collected or processed, when you withdraw your consent, when data is unlawfully processed, to comply with a legal obligation of the EU or a Member State, or when you object to the processing and CIR is unable to demonstrate compelling, legitimate grounds for the processing which overrides your rights, freedoms or interests. Personal data does not have to be erased when and to the extent it is necessary for the establishment, exercise or defense of legal claims.</li>
                                <li><strong>Right to restrict processing:</strong> You have a right to restrict the processing of your personal data when you contest the accuracy of the personal data in our possession until CIR is able to verify its accuracy, or if the processing is unlawful and you oppose its erasure and request restriction instead.</li>
                                <li><strong>Right to object to processing:</strong> You have the right to object to processing when it is based on a legitimate interest of the controller or a third party, or to processing that occurs for direct marketing purposes.</li>
                                <li><strong>Right to data portability:</strong> You may request that CIR provide a copy of your information to you in a structured, commonly used and machine-readable format in certain circumstances. The right to data portability is triggered when processing activity was based on your consent, or was necessary for the performance of a contract, and the processing was carried out by automated means. This right, however, shall not adversely affect the rights of others.</li>
                                <li><strong>Onward transfer:</strong> If CIR intend to disclose your personal information to any third party that will carry out processing on our behalf, CIR will enter into a contract with that third party that provides that your personal information may be processed only for limited and specified purposes consistent with the consent that you have provided to us, and that the third party must provide the same level of protection for your personal information that CIR is obligated to provide under this privacy policy while it is processing your personal information.</li>
                                <li><strong>Sensitive information:</strong> Information related to your racial or ethnic identity, political opinions, religious or philosophical beliefs, trade union membership, health (including genetic and biometric data), sex life or sexual orientation (Sensitive Information) is afforded special protection under EU law. Please note CIR does not currently intend to collect any Sensitive Information through the Site. CIR will not knowingly collect, use or disclose any Sensitive Information about you through the Site without your express consent, subject to certain limited exceptions applicable under EU law.</li>
                                <li><strong>Automated decision-making:</strong> You have the right not to be subjected to decision-making based solely on automated processing or profiling that either significantly affects you or results in some sort of legal effect. This right does not apply to decisions that are necessary for entering into or performing a contract with you or are based on your explicit consent.</li>
                                <li><strong>Right to complain:</strong> You also have the right to lodge a complaint with the supervisory authority about our data privacy practices where you reside.</li>
                                <li><strong>Changes to processing by CIR:</strong> If CIR is using your personal information on the basis of your consent, and CIR change this privacy policy to permit any use or disclosure of your personal information that is materially different from the uses for which it was originally collected or subsequently authorized by you, CIR will obtain your consent before CIR make such further uses of your personal information.</li>
                            </ul>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                <strong>How to exercise these rights:</strong> To exercise any of your rights, you can file a request via email at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                . CIR will review any requests CIR receive and will endeavour to respond in a timely manner. For security reasons, CIR may request specific information from you to help us confirm your identity before taking action on any request, and to ensure your right of access and the exercise any of GDPR right does not adversely affect the rights of others. CIR reserve the right to refuse to act on a request, or to charge a reasonable administrative fee when a request is either manifestly unfounded or excessive because of its repetitive character.
                            </p>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                Accordingly, CIR is transferring your personal information from the EU to the U.S. based on your consent, or our need to use your personal information to provide information, products that you order or request from us, and subject to the additional protections described below.
                            </p>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                CIR is the data controller for any personal information provided via Site. CIR does not have a data protection officer in the EU. Any information that you provide to us will be stored in the U.S.
                            </p>
                            <p className="text-gray-300 leading-relaxed mt-2">
                                CIR will retain any personal information that you provide via Site for the time required to pursue the purposes for which it was collected, including the purpose of satisfying any applicable legal, professional, contractual, regulatory, accounting or reporting requirements. If you request that CIR stop sending you marketing materials, CIR will continue to keep a record of your contact details and appropriate information to enable us to comply with your request not to be contacted by us.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">How User can Complain</h2>
                            <p className="text-gray-300 leading-relaxed">
                                If you are not happy with our privacy policy or if have any complaints, then you may email us at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                . If a dispute is not settled then CIR hope you will agree to attempt to resolve it by engaging in good faith with us in a process of mediation or arbitration.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Changes to this Privacy Policy</h2>
                            <p className="text-gray-300 leading-relaxed">
                                CIR has the discretion to update this privacy policy at any time. When CIR do, CIR will revise the updated date at the bottom of this page. CIR encourage Users to frequently check this page for any changes to stay informed about how CIR is helping to protect the personal information CIR collect. You acknowledge and agree that it is your responsibility to review this privacy policy periodically and become aware of modifications.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">User's acceptance of this Privacy Policy</h2>
                            <p className="text-gray-300 leading-relaxed">
                                By using this Site, you signify your acceptance of this policy. If you do not agree to this policy, please do not use the Site. Your continued use of the Site following the posting of changes to this policy will be deemed your acceptance of those changes.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-xl font-semibold text-white mb-3">Contacting CIR</h2>
                            <p className="text-gray-300 leading-relaxed">
                                One of CIR's main priorities is the privacy of our Users. This privacy policy document contains types of information that is collected and recorded by CIR and how CIR use it. If you have any questions about this Privacy Policy, the practices of this Site, or your dealings with this Site, please contact us at{" "}
                                <a href="mailto:support@epsa.app" className="text-blue-200 hover:underline">
                                    support@epsa.app
                                </a>
                                .
                            </p>
                        </section>
                    </div>

                    <div className="mt-6 flex justify-center">
                        <Button
                            variant="outline"
                            className="text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                            onClick={handleGoBack}
                        >
                            Go Back
                        </Button>
                    </div>
                </CardContent>
            </Card>
            <footer className="mt-6 text-center text-gray-400 text-xs w-full">
                © {new Date().getFullYear()} CIR Inc. All rights reserved.
                <br />
                <a href="/privacy-policy" className="text-blue-200 hover:underline">Privacy Policy</a> |{" "}
                <a href="/terms-and-conditions" className="text-blue-200 hover:underline">Terms of Service</a>
            </footer>
        </div>
    );
}

