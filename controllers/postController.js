const Post = require('../models/Post')

// view create screen
exports.viewCreateScreen = (req, res) => res.render('create-post')

// create post via session
exports.create = (req, res) => {
    if (!req.session.user) {
        req.flash("errors", "You must be logged in")
        return req.session.save(() => res.redirect('/'))
    }

    let post = new Post(req.body, req.session.user._id)

    post.create()
        .then(() => {
            req.flash("success", "Post successfully created")
            req.session.save(() => res.redirect('/'))
        })
        .catch(errors => {
            errors.forEach(e => req.flash("errors", e))
            req.session.save(() => res.redirect('/create-post'))
        })
}

// create post via API
exports.apiCreate = (req, res) => {
    if (!req.apiUser || !req.apiUser._id) return res.status(401).json({ error: "Must be logged in" })

    let post = new Post(req.body, req.apiUser._id)

    post.create()
        .then(() => res.json({ message: "congrats" }))
        .catch(errors => res.status(400).json({ errors }))
}

// view single post
exports.viewSingle = async function (req, res) {
    console.log("Requested post ID:", req.params.id)
    console.log("Visitor ID:", req.visitorId)
    try {
        let post = await Post.findSingleById(req.params.id, req.visitorId)
        console.log("Found post:", post)
        res.render('single-post-screen', { title: post.title, post: post })
    } catch (err) {
        console.log("Post not found or invalid ID", err)
        res.render('404')
    }
}

// edit post
exports.viewEditScreen = async (req, res) => {
    try {
        const post = await Post.findSingleById(req.params.id, req.session.user ? req.session.user._id : null)
        if (!post.isVisitorOwner) {
            req.flash("errors", "You do not have permission")
            return req.session.save(() => res.redirect('/'))
        }
        res.render("edit-post", { post })
    } catch {
        res.render("404")
    }
}

exports.edit = (req, res) => {
    let post = new Post(req.body, req.session.user._id, req.params.id)
    post.update()
        .then(status => {
            req.flash("success", "Post updated")
            req.session.save(() => res.redirect(`/post/${req.params.id}`)) // redirect to updated post
        })
        .catch(err => {
            req.flash("errors", err)
            req.session.save(() => res.redirect(`/post/${req.params.id}/edit`))
        })

}

exports.delete = (req, res) => {
    Post.delete(req.params.id, req.session.user._id)
        .then(() => {
            req.flash("success", "Post deleted")
            req.session.save(() => res.redirect(`/profile/${req.session.user.username}`))
        })
        .catch(err => {
            req.flash("errors", err)
            req.session.save(() => res.redirect('/'))
        })
}

exports.apiDelete = (req, res) => {
    Post.delete(req.params.id, req.apiUser._id).then(() => {
           res.json("Success")
        }).catch(err => {
            res.json("You do not have permission to perform that action.")
        })
}

exports.search = (req, res) => {
    Post.search(req.body.searchTerm)
        .then(posts => res.json(posts))
        .catch(() => res.json([]))
}
